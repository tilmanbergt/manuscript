/**
 * Pick a mark (technical-design-pick-mark-in-review.md §2): the marks on a page that tagged text
 * without a mark ("?") can be linked to from the Review, taken from what the page's reading
 * already holds. A deletion without tagged text (strike, strike with short lines, slash) can
 * become a replacement; an unclear mark that one of its readings makes a caret or a replace mark
 * can become an insertion or a replacement. Marks linked to other text are not offered (#115).
 * Whether the strokes really take text is decided once more at Link, by pass 1 as Select mark
 * does. Pure.
 */
import type {Change, PageTextbox} from '../markerTypes';
import type {PenEditMark} from '../penEditModel';
import type {PlaceAt} from './place';
import type {Reading} from './reading';
import {storedMarkOf} from './storedMark';
import type {ToDecideItem} from './toDecide';

export type PickTarget = {kind: 'change'; opId: string} | {kind: 'decide'; key: string};

export type PickCandidate = {
  /** What the page or the To decide list shows it as (a change's sign, a row). */
  target: PickTarget;
  /** The page's strokes of the mark, by number. */
  strokeNums: number[];
  kind: 'replacement' | 'insertion';
  /** Where the text goes, and the textbox's text there (the preview's result line). */
  place: PlaceAt;
  text: string;
};

export type PickPage = {
  changes: Change[];
  toDecide: ToDecideItem[];
  pageText?: {textboxes: Array<Pick<PageTextbox, 'uuid' | 'text'>>};
};

const kindOf = (mark: PenEditMark): PickCandidate['kind'] => (mark.kind === 'replace' ? 'replacement' : 'insertion');

/** A deletion that no tagged text owns: its strokes, its range, its textbox's text. */
function ofChange(change: Change, texts: Map<string, string>): PickCandidate | null {
  const text = texts.get(change.uuid);
  if (change.kind !== 'delete' || change.owner || change.strokes.length === 0 || text === undefined) {
    return null;
  }
  return {
    target: {kind: 'change', opId: change.id},
    strokeNums: [...change.strokes],
    kind: 'replacement',
    place: {uuid: change.uuid, numInPage: change.numInPage, lineIndex: change.lineIndex, start: change.range.start, end: change.range.end},
    text,
  };
}

/** An unclear mark: its first reading that takes text and has a place. */
function ofUnclear(item: ToDecideItem): PickCandidate | null {
  if (item.kind !== 'unclear' || !item.strokeNums || item.strokeNums.length === 0) {
    return null;
  }
  const readings: Reading[] = item.readings;
  for (let index = 0; index < readings.length; index += 1) {
    const mark = storedMarkOf(readings[index]);
    const option = item.options?.[index];
    if (mark && option?.at) {
      return {target: {kind: 'decide', key: item.key}, strokeNums: [...item.strokeNums], kind: kindOf(mark), place: option.at, text: option.text};
    }
  }
  return null;
}

/** The page's candidates: deletions in reading order, then unclear marks in list order. */
export function pickCandidates(page: PickPage): PickCandidate[] {
  const texts = new Map((page.pageText?.textboxes ?? []).map(textbox => [textbox.uuid, textbox.text]));
  return [
    ...page.changes.map(change => ofChange(change, texts)),
    ...page.toDecide.map(ofUnclear),
  ].filter((candidate): candidate is PickCandidate => candidate !== null);
}

/** The key a candidate's sign or row has on the page (`PageBody`'s hits). */
export function pickKey(target: PickTarget): string {
  return target.kind === 'change' ? target.opId : target.key;
}

/**
 * The text as it will read once linked, a few words each side: the new text in place of the
 * struck words, or at the caret with a space on each side where it falls between words.
 */
export function pickResult(candidate: Pick<PickCandidate, 'place' | 'text'>, insert: string, context = 24): {before: string; removed: string; inserted: string; after: string} {
  const {text, place} = candidate;
  const start = Math.max(0, Math.min(text.length, place.start));
  const end = Math.max(start, Math.min(text.length, place.end));
  let inserted = insert.trim();
  if (start === end && inserted) {
    // Inside a word letters go in without spaces; elsewhere the words keep a space on each side.
    const left = place.mode !== 'inWord' && start > 0 && !/\s/.test(text[start - 1]);
    const right = place.mode !== 'inWord' && end < text.length && !/\s/.test(text[end]);
    inserted = `${left ? ' ' : ''}${inserted}${right ? ' ' : ''}`;
  }
  const before = text.slice(Math.max(0, start - context), start);
  const after = text.slice(end, end + context);
  return {
    before: `${start > context ? '…' : ''}${before}`,
    removed: text.slice(start, end),
    inserted,
    after: `${after}${end + context < text.length ? '…' : ''}`,
  };
}
