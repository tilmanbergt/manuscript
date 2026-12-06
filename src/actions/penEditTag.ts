import type {Element} from 'sn-plugin-lib';
import {recognizeInBackground} from './backgroundRecognition';
import {findMark} from './markFromRecord';
import {holdHostWork} from './hostWork';
import {
  activePenEditsOnPage,
  badgeAnchor,
  tagId,
  awaitingEntry,
  kindOfMark,
  linkedNumbersOnPage,
  linkPenEdit,
  MAX_DECLARED_MARK_STROKES,
  takenCaretRects,
  takenStrikeRects,
  updatePenEdit,
  type PenEditEntry,
  type PenEditMark,
} from '../domain/penEditModel';
import {ownedRects} from '../domain/penEditPairing';
import type {MarkStroke} from '../domain/marks/markStroke';
import {readDeclared} from '../domain/marks/pass1';
import {idsWithRole, type Reading} from '../domain/marks/reading';
import {markSign} from '../domain/marks/markSign';
import {NO_MARK_REASON} from '../domain/marks/reasons';
import {storedMarkOf} from '../domain/marks/storedMark';
import {buildRecognizeRect} from '../domain/markerStrokes';
import {
  BADGE_SIZE_PX,
  badgeNumberRect,
  circlePolygon,
  newPenEditId,
  nextPenEditNumber,
  parsePenEditUserData,
  penEditNumberText,
  type PenEditKind,
} from '../domain/penEditTags';
import {changePenEditIndex, readPenEditIndex} from '../storage/penEditStore';
import type {LassoSnapshot} from '../supernote/lassoRead';
import {insertTagElements, setSnippetNumber, tagUserStrokes, type TagBadge, type TagNumber} from '../supernote/penEditElements';
import {recycleWindow} from '../supernote/penEditPageRead';
import {startTiming} from '../utils/perf';
import {knownStroke, probeLassoAgainstBuffer, probeMarkAgainstBuffer} from './inkProbe';
import {beginPageWrite} from './pageWrites';
import {startTagLog} from './tagStepLog';
import {getSettings} from '../storage/settingsFile';
import {
  discardSidemarkData,
  readSidemarkLasso,
  recycleLasso,
  settleAfterLasso,
  storeSidemarkData,
  writeSidemark,
  type SidemarkStoring,
} from './sidemarkWrite';

/**
 * The "Insertion or Replacement" lasso button (technical-design-pen-edits.md §3.4,
 * technical-design-pen-edits-2.md §3, §4): store the lassoed handwriting, pair it with the mark
 * written just before it (a replace mark makes it a replacement, a caret an insertion), put the
 * badges and numbers on the page, and write the tag onto the user's strokes. While a snippet waits
 * for its mark (Select mark), a lasso of a few strokes becomes that mark instead. No recognition
 * here, and no plugin screen unless something needs a word: the outcome is kept here for App.
 */

/** Which change the review opens at after a mark was selected from it. */
export type ReviewFocus = {notePath: string; page: number; penEditId: string; number: number; kind: PenEditKind};

export type PenEditTagOutcome =
  | {kind: 'tagged'; tagKind: PenEditKind; number: number}
  /** `saving`: shown as soon as the search found no mark, while the tag is still being stored. */
  | {kind: 'noMark'; id: string; saving?: boolean}
  | {kind: 'markAttached'; tagKind: PenEditKind; number: number; fromReview: boolean; focus: ReviewFocus}
  /** Select mark read no mark that takes text: the strokes (flat x,y lists) and pass 1's reason. */
  | {kind: 'markNotClear'; id: string; strokes: number[][]; reason: string}
  /** "Comment or Image" read the lasso: the card asks which (`noteTag.ts`). */
  | {kind: 'chooseNote'}
  | {kind: 'empty'}
  | {kind: 'busy'}
  | {kind: 'failed'; detail: string};

let outcome: PenEditTagOutcome | null = null;
const listeners = new Set<() => void>();

export function getPenEditOutcome(): PenEditTagOutcome | null {
  return outcome;
}

export function setPenEditOutcome(next: PenEditTagOutcome | null): void {
  outcome = next;
  Array.from(listeners).forEach(listener => listener());
}

export function subscribePenEditOutcome(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let reviewFocus: ReviewFocus | null = null;
const focusListeners = new Set<() => void>();

export function getReviewFocus(): ReviewFocus | null {
  return reviewFocus;
}

export function setReviewFocus(next: ReviewFocus | null): void {
  reviewFocus = next;
  Array.from(focusListeners).forEach(listener => listener());
}

export function subscribeReviewFocus(listener: () => void): () => void {
  focusListeners.add(listener);
  return () => {
    focusListeners.delete(listener);
  };
}

/**
 * The card for a tag whose search found no mark, shown while the tag is still being stored. Its
 * buttons wait for the final outcome, which `presentTagOutcome` puts in its place.
 */
export function presentEarlyNoMark(notice: {id: string}): void {
  setPenEditOutcome({kind: 'noMark', id: notice.id, saving: true});
}

/**
 * Hands the outcome to App and says whether the plugin view must open: a tag or a mark selected
 * from the tag card shows nothing but the numbers on the page; a mark selected from the review
 * opens the review again at that change; everything else opens the result card.
 */
export function presentTagOutcome(result: PenEditTagOutcome): boolean {
  if (result.kind === 'busy') {
    return false;
  }
  if (result.kind === 'tagged') {
    // A card opened early for this tag can't be right any more; it never is for a found mark.
    return false;
  }
  if (result.kind === 'markAttached') {
    if (!result.fromReview) {
      return false;
    }
    setReviewFocus(result.focus);
    return true;
  }
  setPenEditOutcome(result);
  return true;
}

let running = false;

/** Holds the host queue (pen-up record reads, background recognition) while it runs (technical-design-pen-up-record.md §2). */
export async function tagPenEdit(options: {onNoMark?: (notice: {id: string}) => void} = {}): Promise<PenEditTagOutcome> {
  const release = holdHostWork();
  try {
    return await tagPenEditHeld(options);
  } finally {
    release();
  }
}

/**
 * `onNoMark` is called as soon as the search found no mark, before the slow part of the tag
 * (writing onto the page and saving the note): the card can open right away and wait there.
 */
async function tagPenEditHeld(
  options: {onNoMark?: (notice: {id: string}) => void} = {},
): Promise<PenEditTagOutcome> {
  if (running) {
    console.warn('[PenEdit] tag already running - press ignored');
    return {kind: 'busy'};
  }
  running = true;
  const start = Date.now();
  const steps: Record<string, number> = {};
  let last = start;
  const step = (name: string) => {
    const now = Date.now();
    steps[name] = now - last;
    last = now;
  };
  const id = newPenEditId(new Date());
  // The step log goes to a file before each call to NOTE, so a crash shows where it happened.
  const log = await startTagLog('tag', id);
  let snap: LassoSnapshot | null = null;
  let windowElements: Map<string, Element> | null = null;
  // Plugin-file work runs while the host works: the index is read during the lasso read, and the
  // strokes and picture are stored during inserting. Only the index entry waits for
  // the badge to be on the page.
  let storing: SidemarkStoring | null = null;
  let stored = false;
  const indexRead = readPenEditIndex().catch(error => {
    console.warn('[PenEdit] early index read failed', String(error));
    return null;
  });
  try {
    await log('lasso.read');
    const read = await readSidemarkLasso(id, '[PenEdit]');
    snap = read.snap;
    step('lasso');
    if (!read.lasso.ok) {
      await log('end', {outcome: read.lasso.empty ? 'empty' : 'failed', detail: read.lasso.empty ? null : read.lasso.detail});
      return read.lasso.empty ? {kind: 'empty'} : {kind: 'failed', detail: read.lasso.detail};
    }
    await log('lasso.done', {
      page: read.lasso.page,
      strokes: read.lasso.snap.strokes.length,
      lassoRect: read.lasso.lassoRect,
      fromRecord: read.lasso.snap.fromRecord,
      strokesMs: read.lasso.snap.timingsMs.strokes ?? null,
      // Each of NOTE's lasso calls, timed (technical-design-pen-up-record.md §11).
      lassoTimings: read.lasso.snap.timingsMs,
    });
    const lasso = read.lasso;
    const {notePath, page} = lasso;
    const lassoSnap = lasso.snap;
    // Ink probe round 2: would the pen-up buffer have known these strokes? (no-op unless recording)
    probeLassoAgainstBuffer(
      id,
      page,
      lassoSnap.strokeElements.map(element => knownStroke(element.uuid, element.numInPage, buildRecognizeRect(element.recognizeResult))),
      lasso.lassoRect,
      steps.lasso ?? 0,
      lassoSnap.timingsMs,
      {nums: lassoSnap.strokeNums, rects: lassoSnap.strokeRects, strokes: lassoSnap.strokes, pageSize: lassoSnap.pageSize},
    );

    const {index} = (await indexRead) ?? (await readPenEditIndex());
    step('index');

    // A snippet waiting for its mark (Select mark): a lasso of a few strokes, none of them tagged
    // already, is that mark rather than new text.
    const waiting = awaitingEntry(index, notePath, page, new Date());
    if (
      waiting &&
      lassoSnap.strokes.length <= MAX_DECLARED_MARK_STROKES &&
      !lassoSnap.strokeElements.some(element => parsePenEditUserData(element.userData) !== null)
    ) {
      await log('end', {outcome: 'selectMark', waiting: waiting.id});
      return await attachSelectedMark(lassoSnap, waiting, lasso.hiddenAt);
    }

    storing = storeSidemarkData(id, lassoSnap);

    // Both marks are looked for; the snippet belongs to the one written last before it
    // (pass 1, `readLookBack`). The read stops once a whole replace mark is in the window:
    // everything newer was read before it, so a newer caret is in the window too. Points are read
    // only for caret-sized strokes and the two newest that may be a slash.
    // Strokes that already belong to tagged text (its handwriting or its mark) are never the mark
    // of this text: skipped by their tag while reading, and by their stored place here.
    const lowest = Math.min(...lassoSnap.strokeNums);
    const taken = {strikes: takenStrikeRects(index, notePath, page), carets: takenCaretRects(index, notePath, page)};
    const owned = ownedRects(activePenEditsOnPage(index, notePath, page));
    await log('lookBack.read', {lowest});
    // From the pen-up record when that is switched on and can vouch for it, else read from the
    // page (technical-design-pen-up-record.md §4).
    const result = await findMark({notePath, page, lowest, pageSize: lassoSnap.pageSize, taken, owned});
    windowElements = result.elements;
    const {window, reading} = result;
    const lookBack = {read: result.read, ms: Date.now() - last};
    step('lookBack');
    if (reading && windowElements) {
      const elements = windowElements;
      probeMarkAgainstBuffer(
        id,
        page,
        reading.strokes
          .map(strokeId => elements.get(strokeId))
          .filter((element): element is Element => !!element)
          .map(element => knownStroke(element.uuid, element.numInPage, buildRecognizeRect(element.recognizeResult))),
        lookBack.ms,
      );
    }
    const mark: PenEditMark | null = reading ? storedMarkOf(reading) : null;
    const tagKind = kindOfMark(mark);
    // Numbers are given at link time and count only the page's linked texts; text without a mark
    // shows "?" (technical-design-mark-dialogue.md §4.1).
    const number = mark ? nextPenEditNumber(linkedNumbersOnPage(index, notePath, page)) : null;
    const extra = markBadges(reading, number, lassoSnap.pageSize?.width ?? 0);
    await log('lookBack.done', {
      source: result.source,
      ...(result.fallback ? {fallback: result.fallback} : {}),
      read: result.read,
      window: window.length,
      mark: reading ? markKindOf(reading) : null,
      markStrokes: reading?.strokes.length ?? 0,
      ownCircle: !!reading?.numberPlace,
      number,
      ring: extra.badges.length > 0 ? extra.numbers[0]?.rect ?? null : null,
    });
    if (!mark && options.onNoMark) {
      try {
        options.onNoMark({id});
      } catch (error) {
        console.warn('[PenEdit] early no-mark notice failed', String(error));
      }
      step('noMarkShown');
    }

    const strokesToTag: Array<{element: Element; role: 'stroke' | 'mark'}> = lassoSnap.strokeElements.map(element => ({
      element,
      role: 'stroke' as const,
    }));
    if (reading && windowElements) {
      for (const strokeId of reading.strokes) {
        const element = windowElements.get(strokeId);
        if (element) {
          strokesToTag.push({element, role: 'mark'});
        }
      }
    }
    const written = await writeSidemark(
      {
        id,
        kind: tagKind,
        lasso,
        number,
        mark,
        strokes: strokesToTag,
        extra,
        storing,
        log,
        insertFirst: getSettings().experimental.insertFirst,
      },
      step,
    );
    if (!written.ok) {
      await log('end', {outcome: 'failed', detail: written.detail});
      return {kind: 'failed', detail: written.detail};
    }
    stored = true;

    console.log(
      '[PenEdit] tag',
      JSON.stringify({
        id,
        kind: tagKind,
        page,
        number,
        strokes: lassoSnap.strokes.length,
        strokeNums: [Math.min(...lassoSnap.strokeNums), Math.max(...lassoSnap.strokeNums)],
        paired: !!mark,
        markKind: reading ? markKindOf(reading) : null,
        ownCircle: !!reading?.numberPlace,
        lookBack,
        strokesTagged: written.tagged.tagged,
        tagError: written.tagged.error,
        tagMs: written.tagged.ms,
        hasPicture: written.picture.kept,
        pictureError: written.picture.error,
        saved: written.placed.saved,
        createMs: written.placed.createMs,
        insertMs: written.placed.insertMs,
        saveMs: written.placed.saveMs,
        retried: written.placed.retried,
        lassoTimings: lassoSnap.timingsMs,
        steps,
        totalMs: Date.now() - start,
      }),
    );
    await log('end', {outcome: !mark || number === null ? 'noMark' : 'tagged', totalMs: Date.now() - start});
    // Starts once this tag has ended and released the host queue (technical-design-pen-up-record.md §5).
    recognizeInBackground(id, page);
    if (!mark || number === null) {
      return {kind: 'noMark', id};
    }
    return {kind: 'tagged', tagKind, number};
  } catch (error) {
    console.error('[PenEdit] tag failed', JSON.stringify({id, steps, error: String(error)}));
    await log('end', {outcome: 'error', error: String(error)});
    return {kind: 'failed', detail: error instanceof Error ? error.message : 'The tag could not be saved.'};
  } finally {
    if (storing && !stored) {
      // Nothing was tagged: the stored handwriting would belong to no entry.
      await discardSidemarkData(id, storing);
    }
    running = false;
    recycleLasso(snap);
    if (windowElements) {
      recycleWindow(windowElements);
    }
  }
}

/** The mark's kind for the log: `caret-down`, `slash`, `loop`, `strike`. */
function markKindOf(reading: Reading): string {
  return reading.direction ? `caret-${reading.direction}` : reading.kind === 'replaceLoop' ? 'loop' : reading.kind;
}

/**
 * The number at a mark (`markSign`, technical-design-mark-number-circles.md §3.2): in the user's
 * circle or the strike's loop, else in a ring the plugin draws beside the mark, clear of the text.
 */
function markBadges(reading: Reading | null, number: number | null, pageWidth: number): {badges: TagBadge[]; numbers: TagNumber[]} {
  if (!reading) {
    return {badges: [], numbers: []};
  }
  const sign = markSign(reading, BADGE_SIZE_PX, pageWidth);
  return {
    badges: sign.ring ? [{role: 'markring', points: circlePolygon(sign.ring)}] : [],
    numbers: [{role: 'marknum', rect: badgeNumberRect(sign.numberIn, number), box: sign.numberIn, text: penEditNumberText(number)}],
  };
}

/** The lasso's strokes with their points and recognize rects, as a selected mark is read from them. */
function declaredStrokes(snap: LassoSnapshot): MarkStroke[] {
  const strokes: MarkStroke[] = [];
  snap.strokes.forEach((stroke, index) => {
    const element = snap.strokeElements[index];
    const rect = snap.strokeRects[index];
    const points: Array<{x: number; y: number}> = [];
    for (let i = 0; i + 1 < stroke.points.length; i += 2) {
      points.push({x: stroke.points[i], y: stroke.points[i + 1]});
    }
    if (!element || !rect || points.length < 2) {
      return;
    }
    // The recognize rect, as everywhere marks are matched on the page again.
    strokes.push({id: element.uuid, numInPage: snap.strokeNums[index], rect: {...rect}, points, straightLine: false});
  });
  return strokes;
}

/**
 * Select mark (technical-design-mark-dialogue.md §4.2): the lassoed strokes become the waiting
 * text's mark (pass 1, `readDeclared`). The index first - the mark, its kind and the next number
 * of the page - then the page: the text's "?" becomes its number, the mark gets its ring and
 * number, the strokes the text's `mark` tag. If the page can't be changed, the index is set back.
 * A lasso that reads as no mark that takes text writes nothing; the card shows the strokes and why.
 */
async function attachSelectedMark(
  snap: LassoSnapshot,
  waiting: PenEditEntry,
  lassoHiddenAt: number,
): Promise<PenEditTagOutcome> {
  const endTotal = startTiming('selectMark.total', {page: waiting.page});
  const page = waiting.page;
  const log = await startTagLog('selectMark', waiting.id, {page, strokes: snap.strokes.length});
  const declared = readDeclared(declaredStrokes(snap));
  const reading = declared.readings.length === 1 ? declared.readings[0] : null;
  const mark = reading ? storedMarkOf(reading) : null;
  if (!reading || !mark) {
    await log('end', {outcome: 'notClear', readings: declared.readings.length});
    console.log(
      '[PenEdit] select mark',
      JSON.stringify({id: waiting.id, result: 'notClear', strokes: snap.strokes.length, readings: declared.readings.length}),
    );
    endTotal({result: 'notClear'});
    return {
      kind: 'markNotClear',
      id: waiting.id,
      strokes: snap.strokes.map(stroke => stroke.points).filter(points => points.length >= 4),
      reason: declared.reason ?? NO_MARK_REASON,
    };
  }
  const {index} = await readPenEditIndex();
  const number = waiting.number ?? nextPenEditNumber(linkedNumbersOnPage(index, waiting.notePath, page));
  const before = waiting;
  await log('index.write', {mark: markKindOf(reading), number});
  await changePenEditIndex(current => linkPenEdit(current, waiting.id, mark, number));
  const setBack = async (detail: string): Promise<PenEditTagOutcome> => {
    await log('end', {outcome: 'failed', detail});
    await changePenEditIndex(current => updatePenEdit(current, waiting.id, () => before)).catch(error =>
      console.warn('[PenEdit] select mark not set back', String(error)),
    );
    endTotal({result: 'failed'});
    return {kind: 'failed', detail};
  };

  const elementsByUuid = new Map(snap.strokeElements.map(element => [element.uuid, element]));
  await log('settle');
  await settleAfterLasso(lassoHiddenAt);
  // Page reads wait until the mark's tag, number and ring are saved (technical-design-ink-timing-probe.md §3).
  const endWrite = beginPageWrite('selectMark');
  try {
    // A copy's elements carry its original's tag (technical-design-copies-and-insert-here.md §1.2).
    const tag = tagId(waiting);
    const anchor = badgeAnchor(waiting);
    await log('strokes.tag', {mark: reading.strokes.length});
    const tagged = await tagUserStrokes(
      page,
      tag,
      reading.strokes
        .map(strokeId => elementsByUuid.get(strokeId))
        .filter((element): element is Element => !!element)
        .map(element => ({element, role: 'mark' as const})),
    );
    await log('number.set', {tagged: tagged.tagged});
    const renumbered = await setSnippetNumber(waiting.notePath, page, tag, number, anchor);
    if (!renumbered.changed) {
      console.warn('[PenEdit] select mark: "?" not changed', JSON.stringify({id: waiting.id, error: renumbered.error}));
    }
    const markTags = markBadges(reading, number, snap.pageSize?.width ?? 0);
    const placed = await insertTagElements({
      page,
      id: tag,
      badges: markTags.badges,
      numbers: markTags.numbers,
      onStep: log,
      drawn: getSettings().experimental.drawnNumbers,
    });
    await log('placed', {placed: placed.placed, saved: placed.saved, retried: placed.retried, error: placed.error, renumbered: renumbered.changed});
    if (!placed.placed) {
      if (renumbered.changed) {
        await setSnippetNumber(waiting.notePath, page, tag, waiting.number, anchor);
      }
      return setBack(`Could not put the number on the mark (${placed.error ?? 'unknown error'}). Please try again.`);
    }
    if (!tagged.tagged) {
      await changePenEditIndex(current => updatePenEdit(current, waiting.id, entry => ({...entry, strokesTagged: false})));
    }
    const tagKind = kindOfMark(mark);
    const fromReview = waiting.awaitingMark?.from === 'review';
    console.log(
      '[PenEdit] select mark',
      JSON.stringify({
        id: waiting.id,
        result: 'attached',
        markKind: markKindOf(reading),
        number,
        questionMarkChanged: renumbered.changed,
        strokes: snap.strokes.length,
        markStrokes: reading.strokes.length,
        numberCircle: idsWithRole(reading, 'number').length > 0,
        strokesTagged: tagged.tagged,
        fromReview,
      }),
    );
    endTotal({result: 'attached'});
    await log('end', {outcome: 'attached'});
    return {
      kind: 'markAttached',
      tagKind,
      number,
      fromReview,
      focus: {notePath: waiting.notePath, page, penEditId: waiting.id, number, kind: tagKind},
    };
  } finally {
    endWrite();
  }
}
