import type {Element} from 'sn-plugin-lib';
import {buildRecognizeRect} from '../domain/markerStrokes';
import type {MarkStroke} from '../domain/marks/markStroke';
import {readDeclared} from '../domain/marks/pass1';
import {idsWithRole, type Reading} from '../domain/marks/reading';
import {NO_MARK_REASON} from '../domain/marks/reasons';
import {storedMarkOf} from '../domain/marks/storedMark';
import {
  badgeAnchor,
  kindOfMark,
  linkedNumbersOnPage,
  linkPenEdit,
  tagId,
  updatePenEdit,
  type PenEditEntry,
} from '../domain/penEditModel';
import {nextPenEditNumber, parsePenEditUserData} from '../domain/penEditTags';
import {changePenEditIndex, readPenEditIndex} from '../storage/penEditStore';
import {getSettings} from '../storage/settingsFile';
import {readStoredStroke} from '../supernote/lassoRead';
import {readPageElements, readPageSizeForDiagnostics} from '../supernote/noteElements';
import {insertTagElements, setSnippetNumber, tagUserStrokes} from '../supernote/penEditElements';
import {startTiming} from '../utils/perf';
import {beginPageWrite} from './pageWrites';
import type {PenEditTagOutcome} from './penEditTag';
import {markBadges} from './sidemarkWrite';
import {startTagLog} from './tagStepLog';

/**
 * Linking tagged text to a mark that is on the page (technical-design-mark-dialogue.md §4.2,
 * technical-design-pick-mark-in-review.md §4): Select mark (the strokes of a lasso) and Pick a
 * mark in the Review (the strokes of a mark the Review found) share it.
 */

/** The mark's kind for the log: `caret-down`, `slash`, `loop`, `strike`. */
export function markKindOf(reading: Reading): string {
  return reading.direction ? `caret-${reading.direction}` : reading.kind === 'replaceLoop' ? 'loop' : reading.kind;
}

/** The mark's strokes as pass 1 reads them, and the page's elements they came from. */
export type MarkInput = {
  strokes: MarkStroke[];
  /** The page's elements of these strokes (by uuid), to tag them. */
  elements: Element[];
  pageWidth: number;
  /** Runs after the index is written and before the page is (Select mark: the lasso settles). */
  beforeWrite?: () => Promise<void>;
};

/**
 * The strokes become the text's mark (pass 1, `readDeclared`). The index first - the mark, its
 * kind and the next number of the page - then the page: the text's "?" becomes its number, the
 * mark gets its ring and number, the strokes the text's `mark` tag. If the page can't be changed,
 * the index is set back. Strokes that read as no mark that takes text write nothing; the outcome
 * holds them and why.
 */
export async function attachMark(waiting: PenEditEntry, input: MarkInput): Promise<PenEditTagOutcome> {
  const endTotal = startTiming('selectMark.total', {page: waiting.page});
  const page = waiting.page;
  const log = await startTagLog('selectMark', waiting.id, {page, strokes: input.strokes.length});
  const declared = readDeclared(input.strokes);
  const reading = declared.readings.length === 1 ? declared.readings[0] : null;
  const mark = reading ? storedMarkOf(reading) : null;
  if (!reading || !mark) {
    await log('end', {outcome: 'notClear', readings: declared.readings.length});
    console.log(
      '[PenEdit] select mark',
      JSON.stringify({id: waiting.id, result: 'notClear', strokes: input.strokes.length, readings: declared.readings.length}),
    );
    endTotal({result: 'notClear'});
    return {
      kind: 'markNotClear',
      id: waiting.id,
      strokes: input.strokes.map(stroke => (stroke.points ?? []).flatMap(point => [point.x, point.y])).filter(points => points.length >= 4),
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

  const elementsByUuid = new Map(input.elements.map(element => [element.uuid, element]));
  await log('settle');
  await input.beforeWrite?.();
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
    const markTags = markBadges(reading, number, input.pageWidth);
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
        await setSnippetNumber(waiting.notePath, page, tag, waiting.number, anchor, waiting.placement === 'here');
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
        strokes: input.strokes.length,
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

/**
 * Pick a mark in the Review (technical-design-pick-mark-in-review.md §4): the strokes of a mark
 * the Review found on the text's page (by number) become its mark, as with Select mark. The page
 * is read once; a stroke that is gone or already belongs to tagged text means the page changed
 * since it was read, and nothing is written. Throws with a message for the user when it can't link.
 */
export async function linkMarkFromReview(id: string, strokeNums: number[]): Promise<void> {
  const {index} = await readPenEditIndex();
  const waiting = index.entries.find(entry => entry.id === id);
  if (!waiting || waiting.mark || waiting.state !== 'active') {
    throw new Error('This text is already linked or no longer on the page.');
  }
  const elements = await readPageElements(waiting.notePath, waiting.page);
  const chosen = elements.filter(element => strokeNums.includes(element.numInPage) && !!element.stroke);
  if (chosen.length !== new Set(strokeNums).size || chosen.some(element => parsePenEditUserData(element.userData) !== null)) {
    throw new Error('The page changed since it was read. Please look at it again.');
  }
  const strokes: MarkStroke[] = [];
  for (const element of chosen) {
    const stored = await readStoredStroke(element);
    const points: Array<{x: number; y: number}> = [];
    for (let i = 0; stored && i + 1 < stored.points.length; i += 2) {
      points.push({x: stored.points[i], y: stored.points[i + 1]});
    }
    const rect = buildRecognizeRect(element.recognizeResult);
    if (rect && points.length >= 2) {
      strokes.push({id: element.uuid, numInPage: element.numInPage, rect: {...rect}, points, straightLine: false});
    }
  }
  const size = await readPageSizeForDiagnostics(waiting.notePath, waiting.page);
  const outcome = await attachMark(waiting, {strokes, elements: chosen, pageWidth: typeof size === 'string' ? 0 : size.width});
  if (outcome.kind === 'markNotClear') {
    throw new Error(`This doesn't read as a mark that takes text: ${outcome.reason}`);
  }
  if (outcome.kind === 'failed') {
    throw new Error(outcome.detail);
  }
}
