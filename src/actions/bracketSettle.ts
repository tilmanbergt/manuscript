import type {Element} from 'sn-plugin-lib';
import {bracketBadgeRect, bracketCandidateIndexes, bracketFingerprint, bracketPlan, findBrackets, LOOK_BACK_STROKES, textBounds, type BracketFind} from '../domain/bracketFind';
import {buildRecognizeRect, isStraightLineGeometryElement, isSupportedEditMarkerElement} from '../domain/markerStrokes';
import type {MarkStroke, Point} from '../domain/marks/markStroke';
import {storedMarkOf} from '../domain/marks/storedMark';
import {linkedNumbersOnPage, takenCaretRects, takenStrikeRects, type PenEditStrokeData} from '../domain/penEditModel';
import {newPenEditId, nextPenEditNumber, parsePenEditUserData} from '../domain/penEditTags';
import type {Rect} from '../domain/textboxModel';
import {getSettings} from '../storage/settingsFile';
import {changePenEditIndex, penEditPicturePath, readPenEditIndex, savePenEditData, temporaryPicturePath} from '../storage/penEditStore';
import {readStoredStroke} from '../supernote/lassoRead';
import {readStrokePath} from '../supernote/markerStrokeRead';
import {readPageContext, readPageSizeForDiagnostics, type PageContext} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {recognizeInBackground} from './backgroundRecognition';
import {holdHostWork, queueHostWork} from './hostWork';
import {cutNotePictures} from '../supernote/notePicture';
import {discardSidemarkData, markBadges, writeSidemark, type SidemarkStoring} from './sidemarkWrite';
import {startTagLog} from './tagStepLog';

/**
 * Handwriting in brackets `[ ]`, found when the Review reads a page (technical-design-bracket-text.md
 * §7, the safety net): the page's free strokes are read in writing order, bracket pairs found with
 * their text, sign and mark, and each written as an entry - a new paragraph right here (`+`), the
 * text of its mark (circle), or text waiting under To decide (no sign, or a circle without a mark)
 * - with its sign on the page and its strokes tagged. Its text is recognised in the background.
 * Points are read only for bracket-sized strokes and the strokes around them.
 */

/** At most this many finds are written per page read; each write reads the page again. */
const MAX_WRITES = 10;
/** Strokes on each side of a bracket whose points are read: a sign has two. */
const SIGN_NEIGHBOURS = 2;

let running: Promise<unknown> = Promise.resolve();

/** What the last settle saw and did, for Write Diagnostic Data (`calmTagging.brackets`). */
export type SettleSummary = {
  page: number;
  signedOnly: boolean;
  freeStrokes: number;
  candidates: number;
  skipped: boolean;
  finds: Array<{outcome: string; sign: string | null; text: number}>;
  written: string[];
  error: string | null;
};
let lastSettle: SettleSummary | null = null;

export function lastSettleSummary(): SettleSummary | null {
  return lastSettle ? {...lastSettle, finds: [...lastSettle.finds], written: [...lastSettle.written]} : null;
}

/** `signedOnly`: only brackets with a sign (at the pen-up: brackets alone wait for theirs). */
type SettleOptions = {signedOnly?: boolean};

/**
 * Per page, the bracket-sized strokes last read without a find: the same strokes again are not
 * read again (a page of handwriting has many tall letters).
 */
const withoutFind = new Map<string, string>();

/**
 * Writes the bracket texts of the page. Returns true when the page changed (the caller reads it
 * again). `context` stays the caller's; pages read here are recycled here. One page at a time.
 */
export function settleBrackets(context: PageContext, options: SettleOptions = {}): Promise<boolean> {
  if (!getSettings().experimental.bracketText) {
    return Promise.resolve(false);
  }
  const next = running.then(() => settleHeld(context, options));
  running = next.catch(() => undefined);
  return next;
}

async function settleHeld(first: PageContext, options: SettleOptions): Promise<boolean> {
  let changed = false;
  let context = first;
  const cuts: Array<{id: string; rect: Rect}> = [];
  const summary: SettleSummary = {page: first.page, signedOnly: !!options.signedOnly, freeStrokes: 0, candidates: 0, skipped: false, finds: [], written: [], error: null};
  lastSettle = summary;
  try {
    for (let round = 0; round < MAX_WRITES; round += 1) {
      const found = await firstFind(context, options, summary);
      if (!found) {
        return changed;
      }
      const written = await writeFind(context, found.find, found.elements);
      if (!written) {
        return changed;
      }
      cuts.push({id: written, rect: padded(textBounds(found.find))});
      summary.written.push(written);
      changed = true;
      if (context !== first) {
        recycleElements(context.pageElements);
      }
      context = await readPageContext(first.notePath, first.page);
    }
    return changed;
  } catch (error) {
    summary.error = String(error);
    console.warn('[Bracket] page not settled', JSON.stringify({page: first.page, error: String(error)}));
    return changed;
  } finally {
    if (context !== first) {
      recycleElements(context.pageElements);
    }
    if (cuts.length > 0) {
      queuePictures(first.notePath, first.page, cuts);
    }
  }
}

/** Room around the handwriting in its picture. */
const PICTURE_MARGIN = 12;

function padded(rect: Rect): Rect {
  return {left: rect.left - PICTURE_MARGIN, top: rect.top - PICTURE_MARGIN, right: rect.right + PICTURE_MARGIN, bottom: rect.bottom + PICTURE_MARGIN};
}

/**
 * The texts' pictures (§8): cut from a picture of the page once the jobs queued before - the
 * texts' recognitions - are done. Until then the Review draws the stored strokes.
 */
function queuePictures(notePath: string, page: number, cuts: Array<{id: string; rect: Rect}>): void {
  queueHostWork('bracket.picture', async () => {
    const pagePng = await temporaryPicturePath(`page-${page}-${Date.now()}`);
    if (!pagePng) {
      return;
    }
    const targets = await Promise.all(cuts.map(async cut => ({...cut, target: await penEditPicturePath(cut.id)})));
    const result = await cutNotePictures(notePath, page, pagePng, targets);
    const done = new Set(targets.filter(cut => result.written.includes(cut.target)).map(cut => cut.id));
    if (done.size > 0) {
      await changePenEditIndex(current => ({
        ...current,
        entries: current.entries.map(entry => (done.has(entry.id) ? {...entry, hasPicture: true} : entry)),
      }));
    }
    console.log('[Bracket] pictures', JSON.stringify({page, cuts: cuts.length, written: done.size, error: result.error}));
  });
}

/** The page's untagged strokes in writing order, with their rects. */
function freeStrokes(elements: Element[]): Array<{element: Element; stroke: MarkStroke}> {
  return elements
    .filter(element => isSupportedEditMarkerElement(element) && parsePenEditUserData(element.userData) === null)
    .sort((a, b) => a.numInPage - b.numInPage)
    .flatMap(element => {
      const rect = buildRecognizeRect(element.recognizeResult);
      return rect
        ? [{element, stroke: {id: element.uuid, numInPage: element.numInPage, rect, points: null, straightLine: isStraightLineGeometryElement(element)}}]
        : [];
    });
}

async function withPoints(items: Array<{element: Element; stroke: MarkStroke}>, indexes: Iterable<number>): Promise<void> {
  await Promise.all(
    [...new Set(indexes)].map(async index => {
      const item = items[index];
      if (!item || item.stroke.points || item.stroke.straightLine) {
        return;
      }
      const points: Point[] = await readStrokePath(item.element);
      item.stroke = {...item.stroke, points: points.length >= 2 ? points : null};
    }),
  );
}

/** The indexes from `from` (at least 0) up to, not including, `to`. */
function range(from: number, to: number): number[] {
  const indexes: number[] = [];
  for (let at = Math.max(0, from); at < to; at += 1) {
    indexes.push(at);
  }
  return indexes;
}

function around(index: number, reach: number, length: number): number[] {
  const indexes: number[] = [];
  for (let at = Math.max(0, index - reach); at <= Math.min(length - 1, index + reach); at += 1) {
    indexes.push(at);
  }
  return indexes;
}

/** The first bracket text of the page, with the page's elements by id; null when there is none. */
async function firstFind(
  context: PageContext,
  options: SettleOptions,
  summary: SettleSummary,
): Promise<{find: BracketFind; elements: Map<string, Element>} | null> {
  const items = freeStrokes(context.pageElements);
  const candidates = bracketCandidateIndexes(items.map(item => item.stroke.rect));
  summary.freeStrokes = items.length;
  summary.candidates = candidates.length;
  if (candidates.length === 0) {
    return null;
  }
  const pageKey = `${context.notePath}|${context.page}`;
  const candidateKey = `${items.length}:${bracketFingerprint(candidates.map(at => items[at].stroke.rect))}`;
  if (withoutFind.get(pageKey) === candidateKey) {
    summary.skipped = true;
    return null;
  }
  await withPoints(items, candidates.flatMap(index => around(index, SIGN_NEIGHBOURS, items.length)));
  const {index} = await readPenEditIndex();
  const taken = {strikes: takenStrikeRects(index, context.notePath, context.page), carets: takenCaretRects(index, context.notePath, context.page)};
  const wanted = (all: BracketFind[]) => (options.signedOnly ? all.filter(find => find.sign !== null) : all);
  let finds = wanted(findBrackets(items.map(item => item.stroke), taken));
  if (finds.length === 0) {
    if (!options.signedOnly) {
      withoutFind.set(pageKey, candidateKey);
    }
    return null;
  }
  withoutFind.delete(pageKey);
  // The mark's window - between the text and the brackets, and right before the text - is read
  // with points once a pair with its text is known.
  const position = new Map(items.map((item, at) => [item.stroke.id, at]));
  const windows = finds.flatMap(find => {
    const ats = find.text.map(stroke => position.get(stroke.id) as number);
    const pairAt = position.get(find.bracketIds[0]) as number;
    return [...range(Math.min(...ats) - LOOK_BACK_STROKES, Math.min(...ats)), ...range(Math.max(...ats) + 1, pairAt)];
  });
  await withPoints(items, windows);
  finds = wanted(findBrackets(items.map(item => item.stroke), taken));
  summary.finds = finds.map(find => ({outcome: find.outcome, sign: find.sign, text: find.text.length}));
  return finds.length > 0 ? {find: finds[0], elements: new Map(items.map(item => [item.stroke.id, item.element]))} : null;
}

/** Stores the text's strokes for recognition (no picture yet: §8). */
function storeText(id: string, elements: Element[], pageSize: PenEditStrokeData['pageSize']): SidemarkStoring {
  return Promise.all(elements.map(readStoredStroke))
    .then(strokes => savePenEditData({version: 1, id, pageSize, strokes: strokes.filter((stroke): stroke is NonNullable<typeof stroke> => !!stroke)}, null))
    .then(
      () => ({kept: false, error: null, failure: null}),
      failure => ({kept: false, error: String(failure), failure: failure ?? 'write failed'}),
    );
}

/** Writes the find; returns its entry's id, or null when nothing was written. */
async function writeFind(context: PageContext, find: BracketFind, elements: Map<string, Element>): Promise<string | null> {
  const {notePath, page} = context;
  const plan = bracketPlan(find);
  const id = newPenEditId(new Date());
  const log = await startTagLog('bracket', id, {page, outcome: find.outcome, sign: find.sign, strokes: find.text.length});
  const byIds = (ids: string[]) => ids.map(strokeId => elements.get(strokeId)).filter((element): element is Element => !!element);
  const textElements = byIds(plan.textIds);
  const size = await readPageSizeForDiagnostics(notePath, page);
  const pageSize = typeof size === 'string' ? null : size;
  const {index} = await readPenEditIndex();
  const mark = plan.reading ? storedMarkOf(plan.reading) : null;
  const number = mark ? nextPenEditNumber(linkedNumbersOnPage(index, notePath, page)) : null;
  const storing = storeText(id, textElements, pageSize);
  const release = holdHostWork();
  let stored = false;
  try {
    const strokeRects = find.text.map(stroke => stroke.rect);
    const rect: Rect = textBounds(find);
    const written = await writeSidemark({
      id,
      kind: plan.kind,
      source: {notePath, page, rect, strokeRects, hiddenAt: null},
      number,
      mark,
      strokes: [
        ...textElements.map(element => ({element, role: 'stroke' as const})),
        ...byIds(plan.markIds).map(element => ({element, role: 'mark' as const})),
        ...byIds(plan.frameIds).map(element => ({element, role: 'frame' as const})),
      ],
      extra: markBadges(plan.reading, number, pageSize?.width ?? 0),
      storing,
      log,
      iconRect: bracketBadgeRect(find),
      here: plan.here,
      ...(plan.bracket ? {bracket: plan.bracket} : {}),
    });
    await log('end', {outcome: written.ok ? find.outcome : 'failed', ...(written.ok ? {} : {detail: written.detail})});
    console.log('[Bracket] written', JSON.stringify({id, page, outcome: find.outcome, sign: find.sign, number, ok: written.ok}));
    if (!written.ok) {
      return null;
    }
    stored = true;
  } finally {
    release();
    if (!stored) {
      await discardSidemarkData(id, storing);
    }
  }
  recognizeInBackground(id, page);
  return id;
}
