import type {Element, TextBox} from 'sn-plugin-lib';
import {buildLockedFontsMessage, fontLockedReason} from '../domain/fontPaths';
import {boundsOfFlatLists, boundsOfPoints, cloneRect} from '../domain/geometry';
import {assembleMarkerPreview} from '../domain/marks/assemble';
import {buildRecognizeRect, isStraightLineGeometryElement, isSupportedEditMarkerElement} from '../domain/markerStrokes';
import {buildTextboxLogSummary, countElementTypes, createEmptyPreview} from '../domain/markerText';
import {isQuietPage, quietSummary} from '../domain/quietPage';
import type {
  Change,
  EditMarkerPreview,
  MarkerPreviewBase,
  MarkerTextboxBase,
  PenTextState,
} from '../domain/markerTypes';
import {changeOf, changeOfInsertion, textboxesOf} from '../domain/marks/changes';
import {placeLinked, type LinkedPlace} from '../domain/marks/linked';
import type {MarkStroke} from '../domain/marks/markStroke';
import {resolvePage, type PageResult, type PageStroke, type StrokeOwner, type StrokeRef} from '../domain/marks/pass2';
import type {Reading} from '../domain/marks/reading';
import {BRACKET_NO_MARK, BRACKET_NO_SIGN, NO_MARK_FOR_TEXT} from '../domain/marks/reasons';
import {readingOfStoredMark} from '../domain/marks/storedMark';
import {decideOptions} from '../domain/marks/decide';
import {isIgnored, paragraphOf, strokesById, unclearItems, type ToDecideItem} from '../domain/marks/toDecide';
import type {TextboxView} from '../domain/marks/textboxView';
import {originalIdOf, tagId, type PenEditEntry} from '../domain/penEditModel';
import {parsePenEditUserData, penEditNumberText} from '../domain/penEditTags';
import {isNormalTextElement, sortTextElements} from '../domain/textboxEditPlan';
import {pageFingerprint, snippetIdsOnPage, type FingerprintElement} from '../domain/pageFingerprint';
import {DEFAULT_FONT_SIZE, type PageElementData, type Rect} from '../domain/textboxModel';
import {loadMarkerStrokeStats, readStrokePath} from '../supernote/markerStrokeRead';
import {readPageContext, readPageSizeForDiagnostics, type PageContext} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {resetFontWarnings} from '../supernote/textboxMetrics';
import {readIgnoredMarks} from '../storage/ignoredMarks';
import {getSettings} from '../storage/settingsFile';
import {peekPenEditIndex, readPenEditIndex} from '../storage/penEditStore';
import {logEditMarker} from '../utils/editMarkerLog';
import {perfEvent, startTiming, timed} from '../utils/perf';
import {getEditMarkerCalibration, noteDiagnosticsPage} from './markerCalibration';
import {createTextboxMeasurer, type MeasuredTextbox, type TextboxMeasurer} from './markerMeasure';
import {cachedPage, poolHit, rememberPage} from './manuscriptCache';
import {waitForPageWrites} from './pageWrites';
import {keepElements} from './note/noteReader';
import {changeStamp, markReviewed} from './note/noteStore';
import {settleBrackets} from './bracketSettle';
import {hostWorkNow} from './hostWork';
import {noteRead} from './reviewOpenLog';
import {loadPenEditContext, pageBadges, placeCaretInsertions, stateOf, syncPenEditsWithPage} from './penEditReview';
import {relocatePreview} from '../domain/manuscriptPages';
import {pageTextOf, readNotesOfPage} from './notesRead';
import type {NoteRow} from '../domain/notes/noteRows';

/**
 * Reading a page's edit marks into a review preview (technical-design-mark-dialogue.md §5.1): the
 * page's strokes and textboxes are read, tagged strokes taken out, pass 1 and pass 2
 * (`domain/marks/`) say what the marks are and where they act, the changes and ignored rows follow
 * (`domain/marks/changes.ts`), insertions are placed at their carets, and the preview is assembled
 * (`domain/marks/assemble.ts`).
 * Measuring is native and done here, only for the textboxes pass 2 asks for. Applying the preview
 * is `markerApply.ts`.
 */

type TextElement = Element & {textBox: TextBox};

/**
 * Reads one page's edit marks into a preview. Marks on a textbox whose font can't be read are
 * ignored, and the preview's font warning says so (technical-design-swap-space-marks.md §2).
 */
export async function analyzeMarkerPage(notePath: string, page: number): Promise<EditMarkerPreview> {
  return (await readMarkerPage(notePath, page, {reuse: false})).preview;
}

export type MarkerPageRead = {
  preview: EditMarkerPreview;
  /** True when the page was as cached and its analysis was reused (only the pen states are new). */
  reused: boolean;
};

/**
 * Reads a page of the Manuscript card (technical-design-manuscript-cache.md §2, §4): with `reuse`,
 * the page's elements are read and compared with the cached fingerprint first, and the cached
 * analysis is kept when nothing changed. Every read is remembered in the cache.
 */
export async function readMarkerPage(
  notePath: string,
  page: number,
  options: {reuse: boolean},
): Promise<MarkerPageRead> {
  return (await readPage(notePath, page, {...options, full: true})) as MarkerPageRead;
}

/**
 * A probe of a page not read yet (technical-design-review-speed.md §3): the page as cached, or a
 * quiet page; null when the page needs the full analysis, which a probe never runs.
 */
export async function probeMarkerPage(notePath: string, page: number): Promise<MarkerPageRead | null> {
  return readPage(notePath, page, {reuse: true, full: false});
}

async function readPage(
  notePath: string,
  page: number,
  options: {reuse: boolean; full: boolean},
): Promise<MarkerPageRead | null> {
  resetFontWarnings();
  let pageElements: Element[] = [];
  const calibration = getEditMarkerCalibration();
  // The plugin's own host job running at the start and end of the read: a slow read waits for it
  // (technical-design-review-fresh-on-open.md §4.1).
  const hostAtStart = hostWorkNow();
  const endTiming = startTiming(options.full ? 'page.read' : 'page.probe', {page, reuse: options.reuse});
  const readStart = Date.now();
  const endRead = (detail: Record<string, unknown>) => {
    const host = {
      hostJobAtStart: hostAtStart.job,
      hostJobMsAtStart: hostAtStart.jobMs,
      hostQueued: hostAtStart.queued,
      hostJobAtEnd: hostWorkNow().job,
    };
    endTiming({...detail, ...host});
    const kind = detail.reused ? 'reused' : detail.quiet ? 'quiet' : detail.needsRead ? 'needsRead' : options.full ? 'full' : 'probe';
    noteRead({at: new Date(readStart).toISOString(), page, ms: Date.now() - readStart, kind, ...host});
  };
  try {
    // A lasso action writing onto the page is finished first; the read time keeps a tag stored
    // during the read from being taken for lost (technical-design-ink-timing-probe.md §3).
    await waitForPageWrites(page);
    let stamp = changeStamp(notePath, page);
    let context = await timed('page.getElements', () => readPageContext(notePath, page), {page});
    pageElements = context.pageElements;
    // Handwriting in brackets becomes tagged text before anything else reads the page
    // (technical-design-bracket-text.md §7); a page that changed is read again.
    if (await timed('page.brackets', () => settleBrackets(context), {page})) {
      recycleElements(pageElements);
      pageElements = [];
      stamp = changeStamp(notePath, page);
      context = await timed('page.getElements', () => readPageContext(notePath, page), {page});
      pageElements = context.pageElements;
    }
    // The note in memory takes this reading too (`note/noteReader.ts`).
    keepElements(notePath, page, pageElements, stamp);
    const readAt = new Date().toISOString();
    const cached = options.reuse ? cachedPage(notePath, page) : null;
    const check = await timed('page.fingerprint', () => fingerprintOf(pageElements, calibration, notePath, page), {page});
    // The page as read before: under this page number, or - pages inserted, deleted or moved -
    // under another (technical-design-review-speed.md §4).
    const known =
      cached && check.fingerprint === cached.fingerprint
        ? cached.preview
        : options.reuse
        ? poolHit(notePath, check.fingerprint)
        : null;
    if (known) {
      const reused = await reuseReading(notePath, page, pageElements, known, readAt);
      if (reused) {
        perfEvent(reused.base && known.base && known.base.page !== page ? 'page.relocated' : 'page.cacheHit', {
          page,
          ...(known.base && known.base.page !== page ? {from: known.base.page} : {}),
        });
        rememberPage(notePath, page, check.fingerprint, reused);
        markReviewed(notePath, page, stamp);
        endRead({reused: true, elements: pageElements.length});
        return {preview: reused, reused: true};
      }
    }
    if (cached || known) {
      perfEvent('page.cacheMiss', {page});
    }
    // A quiet page has nothing for the Review: no pen-edit context, no strokes, no measuring
    // (technical-design-review-speed.md §2).
    if (isQuietPage(pageElements as unknown as PageElementData[], check.activeOnPage)) {
      const summary = quietSummary(pageElements as unknown as PageElementData[]);
      perfEvent('page.quiet', {page, ...summary});
      logEditMarker('quietPage', {page, ...summary});
      const preview = {...createEmptyPreview(), pageText: pageTextOf(page, pageElements)};
      rememberPage(notePath, page, check.fingerprint, preview);
      markReviewed(notePath, page, stamp);
      endRead({reused: false, quiet: true, elements: pageElements.length});
      return {preview, reused: false};
    }
    if (!options.full) {
      endRead({reused: false, needsRead: true, elements: pageElements.length});
      return null;
    }
    noteDiagnosticsPage(page);
    logEditMarker('previewStart', {page, calibration});
    const preview = {...(await analyzePage(context, calibration, readAt)), pageText: pageTextOf(page, pageElements)};
    if (preview.fontWarning) {
      logEditMarker('fontWarning', {fontWarning: preview.fontWarning});
    }
    // After the analysis: it may have moved pen edits to this page in the index.
    const {fingerprint} = await timed('page.fingerprint', () => fingerprintOf(pageElements, calibration, notePath, page), {page});
    rememberPage(notePath, page, fingerprint, preview);
    markReviewed(notePath, page, stamp);
    endRead({
      reused: false,
      elements: pageElements.length,
      textboxes: pageElements.filter(isNormalTextElement).length,
      changes: preview.changes.length,
      penEdits: preview.penEdits.length,
    });
    return {preview, reused: false};
  } finally {
    await timed('page.recycle', () => recycleElements(pageElements), {page});
  }
}

/**
 * A reading kept for this page's fingerprint, if it still holds here
 * (technical-design-review-speed.md §4.2): the page sync runs first (tagged texts follow their
 * badges; copies get their entries) and must change nothing; the reading's pen edits must be
 * exactly the entries of this page now (a copied page has the same fingerprint as its original but
 * its own entries); a reading from another page number is moved to this one. Null: read the page
 * again.
 */
async function reuseReading(
  notePath: string,
  page: number,
  elements: Element[],
  reading: EditMarkerPreview,
  readAt: string,
): Promise<EditMarkerPreview | null> {
  const badges = pageBadges(elements);
  const index = await peekPenEditIndex();
  const tags = new Set(badges.map(badge => badge.tagId));
  const hasEntries = index.entries.some(entry => entry.state === 'active' && entry.notePath === notePath && entry.page === page);
  if ((badges.length > 0 || hasEntries) && (await syncPenEditsWithPage(notePath, page, badges, readAt))) {
    return null;
  }
  const now = (await peekPenEditIndex()).entries.filter(
    entry => entry.state === 'active' && entry.notePath === notePath && entry.page === page && tags.has(tagId(entry)),
  );
  const ids = Object.keys(reading.base?.penStates ?? {}).sort();
  if (ids.join('|') !== now.map(entry => entry.id).sort().join('|')) {
    return null;
  }
  const moved = relocatePreview(reading, page);
  return moved ? withPenStates(moved, now) : null;
}

/**
 * The page's fingerprint, with the pen edits tagged on it (their states refresh a cached preview),
 * and how many active entries of the note the index has on this page (the quiet rule).
 */
async function fingerprintOf(
  elements: Element[],
  calibration: ReturnType<typeof getEditMarkerCalibration>,
  notePath: string,
  page: number,
): Promise<{fingerprint: string; penEntries: PenEditEntry[]; activeOnPage: number}> {
  const ids = snippetIdsOnPage(elements, userData => {
    const tag = parsePenEditUserData(userData);
    return tag?.role === 'snippet' ? tag.id : null;
  });
  // The index as kept in memory, without waiting behind a write (`peekPenEditIndex`).
  const index = await peekPenEditIndex();
  const active = index.entries.filter(entry => entry.state === 'active');
  // Every occurrence of the tags on the page, whatever page it is recorded on: a moved page keeps
  // its fingerprint until its sync has run (technical-design-review-speed.md §13.2).
  const penEntries = ids.size === 0 ? [] : active.filter(entry => ids.has(tagId(entry)));
  return {
    fingerprint: pageFingerprint(elements as unknown as FingerprintElement[], penEntries, calibration),
    penEntries,
    activeOnPage: active.filter(entry => entry.notePath === notePath && entry.page === page).length,
  };
}

/** The pen edits' states as the index has them now (cached previews shown when the card opens). */
export async function currentPenStates(ids: string[]): Promise<Record<string, PenTextState>> {
  if (ids.length === 0) {
    return {};
  }
  const wanted = new Set(ids);
  const {index} = await readPenEditIndex();
  return Object.fromEntries(
    index.entries.filter(entry => wanted.has(entry.id)).map(entry => [entry.id, stateOf(entry)]),
  );
}

/** A cached preview with the pen edits' text, corrections and edges as the index has them now. */
function withPenStates(preview: EditMarkerPreview, entries: PenEditEntry[]): EditMarkerPreview {
  if (!preview.base || entries.length === 0) {
    return preview;
  }
  const penStates = {...preview.base.penStates};
  entries.forEach(entry => {
    if (penStates[entry.id]) {
      penStates[entry.id] = stateOf(entry);
    }
  });
  return {...preview, base: {...preview.base, penStates}};
}

async function analyzePage(
  context: PageContext,
  calibration: ReturnType<typeof getEditMarkerCalibration>,
  readAt: string,
): Promise<EditMarkerPreview> {
  const {notePath, page, pageElements} = context;
  const pen = await timed('page.penContext', () => loadPenEditContext(notePath, page, pageElements, readAt), {page});

  // Tagged snippets' handwriting and the plugin's own badges and numbers are never markers.
  const markers = pageElements.filter(
    element => isSupportedEditMarkerElement(element) && !pen.isExcluded(element),
  );
  const pageTextboxes = pageElements.filter(isNormalTextElement);
  await timed('page.diagnosticsContext', () => logContext(context, markers, pageTextboxes), {page});
  if (markers.length === 0 && pen.entries.length === 0) {
    return createEmptyPreview();
  }

  const measurer = createTextboxMeasurer(calibration);
  // The free strokes, and apart from them the strokes of every linked mark (kept out of pass 1).
  const linkedElements = [...pen.marks.values()].flat();
  const [strokes, linkedStrokes, ignoredKeys] = await timed(
    'page.strokes',
    () => Promise.all([readPageStrokes(markers), readPageStrokes(linkedElements), readIgnoredMarks(notePath)]),
    {page, markers: markers.length},
  );
  const linkedById = new Map(linkedStrokes.map(item => [item.id, item]));
  const linked: LinkedMark[] = pen.entries
    .filter(entry => entry.kind === 'replacement')
    .map(entry => {
      const items = (pen.marks.get(entry.id) ?? []).map(element => linkedById.get(element.uuid)).filter((item): item is PageStroke => !!item);
      const markStrokes = items.map(item => item.stroke).filter((stroke): stroke is MarkStroke => !!stroke);
      return {
        owner: {id: entry.id, number: entry.number, mark: entry.mark},
        reading: entry.mark ? readingOfStoredMark(entry.mark, markStrokes) : null,
        refs: new Map(items.map(item => [item.id, {id: item.id, numInPage: item.numInPage}])),
        confirmed: !!entry.confirmed,
      };
    });

  // Pass 1 and pass 2 (technical-design-mark-dialogue.md §5.1): what the free strokes are and
  // where they and the linked marks act, on plain views of the textboxes; only the textboxes
  // pass 2 asks for are measured.
  const {result, placedLinked, views, measured} = await timed(
    'page.marks',
    () => resolveMeasured(strokes, linked, pageTextboxes, measurer),
    {page},
  );
  result.trace.forEach(entry => logEditMarker(entry.stage, entry.payload));
  const lockedViews = new Set([
    ...result.lockedViews,
    ...placedLinked.map(item => (item.place.kind === 'open' ? item.place.locked?.uuid : undefined)).filter((uuid): uuid is string => !!uuid),
  ]);
  lockedViews.forEach(uuid => {
    const textbox = pageTextboxes.find(item => item.uuid === uuid);
    const measurement = measured.get(uuid);
    if (textbox && measurement) {
      measurer.locked(textbox, measurement);
    }
  });

  const textboxByUuid = new Map(pageTextboxes.map(textbox => [textbox.uuid, textbox]));
  const groupedTextboxes = new Map<string, TextElement>();
  const pageMarks = [...result.marks, ...placedLinked.flatMap(item => (item.place.kind === 'placed' ? [item.place.mark] : []))];
  const changes: Change[] = pageMarks.map(mark => {
    textboxesOf(mark).forEach(uuid => {
      const textbox = textboxByUuid.get(uuid);
      if (textbox) {
        groupedTextboxes.set(uuid, textbox);
      }
    });
    return changeOf(mark);
  });
  const pairedPenEditIds = new Set(placedLinked.filter(item => item.place.kind === 'placed').map(item => item.linked.owner.id));
  const allStrokes = strokesById([...strokes, ...linkedStrokes]);
  const numbers = new Map([...allStrokes.values()].map(stroke => [stroke.id, stroke.numInPage]));
  const toDecide: ToDecideItem[] = [
    ...unclearItems(result.refused, allStrokes, views)
      .filter(item => !item.ignore || !isIgnored(item.ignore, ignoredKeys))
      .map(item => ({...item, options: decideOptions(item.readings, views, numbers)})),
    ...pen.entries.filter(entry => entry.kind === 'unpaired').map(entry => noMarkItem(entry, pen.snippetRects.get(entry.id) ?? entry.rect)),
    ...placedLinked.flatMap(item => (item.place.kind === 'open' ? [placeOpenOfLinked(item.linked, item.place, allStrokes)] : [])),
  ];

  // Insertions: into the paragraph their caret points to, or as a new paragraph between two.
  const pageWidth = pen.entries.some(entry => entry.placement === 'here') ? await pageWidthOf(notePath, page) : 0;
  const placed = await timed(
    'page.carets',
    () =>
      placeCaretInsertions(pen.entries, pen.carets, pageTextboxes, measurer, getSettings().import.structure, {
        snippetRects: pen.snippetRects,
        pageWidth,
      }),
    {page},
  );
  placed.ignored.forEach(({entry, reason}) => {
    // Its caret is gone or doesn't say where: its place stays open. It can also go where its
    // handwriting is; one already placed there that didn't fit keeps Select mark only.
    const caretStrokes = (pen.marks.get(entry.id) ?? []).map(element => allStrokes.get(element.uuid)).filter((stroke): stroke is MarkStroke => !!stroke);
    toDecide.push({
      kind: 'placeOpen',
      key: `open:${entry.id}`,
      summary: `Insertion ${penEditNumberText(entry.number, entry.placement === 'here')}${entry.copyOf ? ' · copy' : ''}`,
      reason,
      penEditId: entry.id,
      number: entry.number,
      rect: boundsOfFlatLists(caretStrokes.map(flatPoints)),
      strokes: caretStrokes.map(flatPoints),
      words: '',
      readings: [],
      guess: null,
      ...(entry.placement === 'here' ? {here: true} : {canPlaceHere: true}),
    });
  });
  placed.inline.forEach(item => {
    groupedTextboxes.set(item.textbox.uuid, item.textbox);
    changes.push(
      changeOfInsertion({penEditId: item.entry.id, number: item.entry.number, textbox: item.textbox, offset: item.offset, mode: item.mode, uncertain: item.uncertain}),
    );
  });
  const insertedIds = new Set([
    ...placed.inline.map(item => item.entry.id),
    ...placed.gaps.map(gap => gap.penEditId),
  ]);

  // Comments and images: their paragraphs; one without a paragraph on its page goes to To decide.
  const notes = await timed('page.notes', () => readNotesOfPage(notePath, page, pageElements, pen.entries, pen.snippetRects), {page});
  toDecide.push(...notes.notes.filter(row => !row.at).map(noParagraphItem));

  const base: MarkerPreviewBase = {
    notePath,
    page,
    changes,
    toDecide: toDecide.map(item => ({
      ...item,
      ...(item.guess ? {text: views.find(view => view.uuid === item.guess?.uuid)?.text ?? ''} : {}),
      paragraph: paragraphOf(item.guess ? {uuid: item.guess.uuid} : {rect: item.rect}, views),
    })),
    markPoints: Object.fromEntries([...allStrokes.values()].map(stroke => [stroke.numInPage, flatPoints(stroke)])),
    textboxes: sortTextElements([...groupedTextboxes.values()]).map(toTextboxBase),
    insertions: placed.gaps,
    // The texts of the changes, and those in To decide (their text is shown and can be corrected);
    // never a note, which is recognized only when asked (Read).
    penEdits: pen.views.filter(
      view => pairedPenEditIds.has(view.id) || insertedIds.has(view.id) || toDecide.some(item => item.penEditId === view.id && item.kind !== 'noParagraph'),
    ),
    penStates: pen.states,
    ...notes,
  };
  const endAssemble = startTiming('page.assemble', {page});
  const preview = assembleMarkerPreview(base, pen.states);
  endAssemble();

  logEditMarker('previewResult', {
    markerCount: markers.length,
    recognizedOperationCount: preview.changes.length,
    penEdits: pen.entries.map(entry => ({
      id: entry.id,
      kind: entry.kind,
      number: entry.number,
      paired: pairedPenEditIds.has(entry.id),
    })),
    toDecideCount: preview.toDecide.length,
    toDecide: preview.toDecide.map(item => [item.kind, item.reason]),
  });

  const locked = measurer.lockedTextboxes();
  const fontWarning =
    buildLockedFontsMessage(
      locked.map(item => item.fontName),
      locked.length,
    ) ?? pen.warning;
  return fontWarning ? {...preview, fontWarning} : preview;
}

/**
 * Pass 2 with lazy measuring: run on the textboxes measured so far, measure the ones it asked for,
 * run again until it asks for none. Every round measures more, so this ends; a textbox is measured
 * once per review (`markerMeasure.ts`).
 */
/** A linked replace mark to place: whose it is, its reading, its strokes by id, and Here. */
type LinkedMark = {owner: StrokeOwner; reading: Reading | null; refs: Map<string, StrokeRef>; confirmed: boolean};

/**
 * Pass 2 with lazy measuring: run on the textboxes measured so far, measure the ones it asked for,
 * run again until it asks for none. Every round measures more, so this ends; a textbox is measured
 * once per review (`markerMeasure.ts`). The linked marks are placed in the same rounds.
 */
async function resolveMeasured(
  strokes: PageStroke[],
  linked: LinkedMark[],
  textboxes: TextElement[],
  measurer: TextboxMeasurer,
): Promise<{
  result: PageResult;
  placedLinked: Array<{linked: LinkedMark; place: LinkedPlace}>;
  views: TextboxView[];
  measured: Map<string, MeasuredTextbox>;
}> {
  const measured = new Map<string, MeasuredTextbox | null>();
  for (;;) {
    const views: TextboxView[] = textboxes.map(textbox => viewOf(textbox, measured));
    const result = resolvePage(strokes, views);
    const wanted = new Set(result.wanted);
    const want = (view: TextboxView) => {
      if (!view.measured) {
        wanted.add(view.uuid);
      }
    };
    const placedLinked = linked.map(item => ({
      linked: item,
      place: placeLinked(item.reading, item.owner, item.refs, views, {confirmed: item.confirmed, want}),
    }));
    const missing = [...wanted].filter(uuid => !measured.has(uuid));
    if (missing.length === 0) {
      const done = new Map<string, MeasuredTextbox>();
      measured.forEach((value, uuid) => {
        if (value) {
          done.set(uuid, value);
        }
      });
      return {result, placedLinked, views, measured: done};
    }
    for (const uuid of missing) {
      const textbox = textboxes.find(item => item.uuid === uuid);
      measured.set(uuid, textbox ? await measurer.measure(textbox) : null);
    }
  }
}

function viewOf(textbox: TextElement, measured: Map<string, MeasuredTextbox | null>): TextboxView {
  const known = measured.has(textbox.uuid);
  const measurement = measured.get(textbox.uuid) ?? null;
  return {
    uuid: textbox.uuid,
    numInPage: textbox.numInPage,
    rect: cloneRect(textbox.textBox.textRect),
    text: textbox.textBox.textContentFull || '',
    measured: known,
    layout: measurement ? measurement.box : null,
    fontReadable: measurement ? measurement.fontReadable : true,
    ...(measurement && !measurement.fontReadable ? {lockedReason: fontLockedReason(measurement.fontName)} : {}),
  };
}

/**
 * The page's strokes as pass 1 reads them, in page order: the rect the stroke statistics give
 * (a straight line's widened to a strike's thickness) and the drawn points. A stroke the host gave
 * no geometry for comes back without one.
 */
async function readPageStrokes(markers: Element[]): Promise<PageStroke[]> {
  return Promise.all(
    markers.map(async marker => {
      const stats = await loadMarkerStrokeStats(marker);
      const ref = {id: marker.uuid, numInPage: marker.numInPage};
      if (isStraightLineGeometryElement(marker)) {
        return {...ref, stroke: stats ? {...ref, rect: stats.rect, points: null, straightLine: true} : null};
      }
      const points = await readStrokePath(marker);
      const rect = stats?.rect ?? (points.length >= 2 ? boundsOfPoints(points) : null);
      return {...ref, stroke: rect ? {...ref, rect, points: points.length >= 2 ? points : null, straightLine: false} : null};
    }),
  );
}

/**
 * The note's page size, asked once per note while the card is open (every page of a note has the
 * same size); an error answer is not kept.
 */
const pageSizes = new Map<string, {width: number; height: number}>();
/**
 * Each note's page width as last read, kept when the card opens again: new paragraphs placed from
 * the index on opening need it without asking NOTE (technical-design-review-fresh-on-open.md §2).
 */
const knownWidths = new Map<string, number>();

/** The note's page width as last read, or 0 when it never was. */
export function knownPageWidth(notePath: string): number {
  return knownWidths.get(notePath) ?? 0;
}

async function pageSizeOf(notePath: string, page: number): Promise<{width: number; height: number} | string> {
  const known = pageSizes.get(notePath);
  if (known) {
    return known;
  }
  const size = await readPageSizeForDiagnostics(notePath, page);
  if (typeof size !== 'string') {
    pageSizes.set(notePath, size);
    knownWidths.set(notePath, size.width);
  }
  return size;
}

/** Forgets the page sizes (the card opens again: the note may be another one). */
export function forgetPageSizes(): void {
  pageSizes.clear();
}

async function logContext(context: PageContext, markers: Element[], textboxes: TextElement[]): Promise<void> {
  const {notePath, page, pageElements} = context;
  logEditMarker('previewContext', {
    notePath,
    page,
    pageSize: await pageSizeOf(notePath, page),
    pageElementCount: pageElements.length,
    elementTypes: countElementTypes(pageElements),
    textboxes: textboxes.map(buildTextboxLogSummary),
    markers: markers.map(marker => ({
      uuid: marker.uuid,
      numInPage: marker.numInPage,
      type: marker.type,
      geometryType: marker.geometry?.type || null,
      layerNum: marker.layerNum,
      recognizeRect: buildRecognizeRect(marker.recognizeResult),
    })),
    // Pen-edit icons and numbers on the page: whether userData survives moves (pen-edits §5).
    penEditElements: pageElements
      .map(element => ({element, tag: parsePenEditUserData(element.userData)}))
      .filter(item => item.tag !== null)
      .map(({element, tag}) => ({
        id: tag?.id,
        role: tag?.role,
        uuid: element.uuid,
        numInPage: element.numInPage,
        rect: element.textBox?.textRect ?? null,
      })),
  });
}

/** Tagged text without a mark ("?"): it waits for Select mark, or goes in right here. */
function noMarkItem(entry: PenEditEntry, rect: Rect): ToDecideItem {
  return {
    kind: 'noMark',
    key: `nomark:${entry.id}`,
    summary: `Text ${penEditNumberText(entry.number)}${entry.copyOf ? ' · copy' : ''}`,
    reason: entry.bracket === 'noSign' ? BRACKET_NO_SIGN : entry.bracket === 'noMark' ? BRACKET_NO_MARK : NO_MARK_FOR_TEXT,
    penEditId: entry.id,
    number: entry.number,
    rect,
    strokes: [],
    words: '',
    readings: [],
    guess: null,
    canPlaceHere: true,
  };
}

/** A comment or image with no paragraph on its page: ‹ › choose one on the pages beside it. */
function noParagraphItem(row: NoteRow): ToDecideItem {
  return {
    kind: 'noParagraph',
    key: `nopara:${row.id}`,
    summary: row.kind === 'comment' ? 'Comment' : 'Image',
    reason: 'No paragraph on this page: choose one on the page before or after.',
    penEditId: row.id,
    number: null,
    rect: row.rect,
    strokes: [],
    words: '',
    readings: [],
    guess: null,
  };
}

/** A linked replace mark that didn't place: its number shows, its place stays open. */
function placeOpenOfLinked(item: LinkedMark, place: Extract<LinkedPlace, {kind: 'open'}>, strokes: Map<string, MarkStroke>): ToDecideItem {
  const parts = [...item.refs.keys()].map(id => strokes.get(id)).filter((stroke): stroke is MarkStroke => !!stroke);
  const pictures = parts.map(flatPoints);
  return {
    kind: 'placeOpen',
    key: `open:${item.owner.id}`,
    summary: `Replacement ${penEditNumberText(item.owner.number)}${originalIdOf(item.owner.id) !== item.owner.id ? ' · copy' : ''}`,
    reason: place.reason,
    penEditId: item.owner.id,
    number: item.owner.number,
    rect: boundsOfFlatLists(pictures),
    strokes: pictures,
    words: '',
    readings: item.reading ? [item.reading] : [],
    guess: place.guess,
  };
}

/** A stroke's points as a flat x,y list (a straight line: its rect's middle line). */
function flatPoints(stroke: MarkStroke): number[] {
  if (stroke.points && stroke.points.length > 0) {
    return stroke.points.flatMap(point => [point.x, point.y]);
  }
  const y = (stroke.rect.top + stroke.rect.bottom) / 2;
  return [stroke.rect.left, y, stroke.rect.right, y];
}

function toTextboxBase(textbox: TextElement): MarkerTextboxBase {
  const box = textbox.textBox;
  return {
    uuid: textbox.uuid,
    numInPage: textbox.numInPage,
    layerNum: textbox.layerNum,
    originalText: box.textContentFull || '',
    textRect: cloneRect(box.textRect),
    fontSize: box.fontSize || DEFAULT_FONT_SIZE,
    fontPath: box.fontPath,
    textAlign: box.textAlign ?? 0,
    textBold: box.textBold ?? 0,
    textItalics: box.textItalics ?? 0,
    textFrameWidthType: box.textFrameWidthType ?? 0,
    textFrameStyle: box.textFrameStyle ?? 0,
    textEditable: box.textEditable ?? 0,
  };
}

/** The page's width for a new textbox; 0 when the host doesn't say. */
async function pageWidthOf(notePath: string, page: number): Promise<number> {
  const size = await pageSizeOf(notePath, page);
  return typeof size === 'string' ? 0 : size.width;
}
