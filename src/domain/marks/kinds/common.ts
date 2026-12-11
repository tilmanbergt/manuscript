import {edgeContext} from '../../edgeShift';
import type {
  Change,
  EdgePoint,
  EdgeView,
  PenOperationStatus,
  PenTextState,
  ReviewChange,
  TextMutationRange,
} from '../../markerTypes';
import {showSplits} from '../../paragraphMarks';
import {penEditNumberText} from '../../penEditTags';
import type {PunctuationChar} from '../shapes/punct';

/**
 * What the kinds of change share (technical-design-consolidation-package-3.md §4.2): where a pen
 * edit's text stands, the placeholder shown while it isn't there, a change's edges for Adjust and
 * the line it reads as, and what a kind's `resolve` gets and gives. Pure.
 */

/**
 * The user's choices in the rows while the review is open, by change id: a swap's "Fix
 * capitals", a close-up's or a join's "Also remove", a punctuation circle's quick pick.
 */
export type RowOptions = Record<string, {fixCase?: boolean; removePunct?: boolean; char?: PunctuationChar}>;

/** What a kind's `resolve` gets for one change inside a textbox. */
export type KindContext = {
  /** The textbox's original text. */
  original: string;
  /** The change's range after the user's nudges. */
  start: number;
  end: number;
  penStates: Record<string, PenTextState>;
  /** The user's choices in the change's row. */
  row: RowOptions[string] | undefined;
};

/**
 * One change resolved: ready (`shown` in the review, `applied` by Apply), waiting for its pen
 * text or the user's pick (shown only, muted), or left out with why (it goes to To decide).
 */
export type Resolved =
  | {state: 'ready'; change: ReviewChange; shown: TextMutationRange; applied: TextMutationRange}
  | {state: 'waiting'; change: ReviewChange; shown: TextMutationRange}
  | {state: 'leftOut'; reason: string};

export function penOperationStatus(state: PenTextState | undefined): PenOperationStatus {
  if (!state) {
    return 'recognizing';
  }
  if (state.correctedText !== null) {
    return state.correctedText.trim() ? 'ready' : 'empty';
  }
  switch (state.status) {
    case 'done':
      return state.text.trim() ? 'ready' : 'empty';
    case 'empty':
      return 'empty';
    case 'failed':
      return 'failed';
    default:
      return 'recognizing';
  }
}

export function penTextOf(state: PenTextState | undefined): string {
  if (!state) {
    return '';
  }
  return (state.correctedText ?? state.text).trim();
}

/** A pen edit's text: where it stands and the text once it is ready ('' before). */
export function penTextNow(state: PenTextState | undefined): {status: PenOperationStatus; text: string} {
  const status = penOperationStatus(state);
  return {status, text: status === 'ready' ? penTextOf(state) : ''};
}

/** A change's pen edit text (`penTextNow`). */
export function penTextFor(change: Change, penStates: Record<string, PenTextState>): {status: PenOperationStatus; text: string} {
  return penTextNow(change.owner ? penStates[change.owner.penEditId] : undefined);
}

/** What the review shows in place of a pen edit's text that isn't there yet. */
export function placeholder(kind: 'replacement' | 'insertion', number: number | null, status: PenOperationStatus, here = false): string {
  const what = `${kind} ${penEditNumberText(number, here)}`;
  switch (status) {
    case 'recognizing':
      return `‹${what} being recognized…›`;
    case 'failed':
      return `‹${what} not recognized - Correct›`;
    default:
      return `‹${what} has no text - Correct›`;
  }
}

export const edgeAt = (original: string, label: string, offset: number): EdgePoint => ({
  label,
  ...edgeContext(original, offset),
});

/** The text around [start, end) with `inserted` in its place, as the change will read. */
export function resultLine(original: string, start: number, end: number, inserted: string): string {
  const around = 24;
  const head = original.slice(Math.max(0, start - around), start);
  const tail = original.slice(end, end + around);
  return `${start - around > 0 ? '…' : ''}${head}${inserted}${tail}${end + around < original.length ? '…' : ''}`.replace(
    /\n/g,
    ' ¶ ',
  );
}

/**
 * The words a change touches, before and after it (technical-design-review-clarity.md §1): the
 * range [start, end) of `original` widened to whole words (and the word on each side when it
 * changes whole words or a gap), and the same words with `inserted` in its place. Paragraph breaks read as "¶".
 * The panel's line `"woords" → "words"` for every kind.
 */
export function changeOutline(original: string, start: number, end: number, inserted: string): {before: string; after: string} {
  const space = (at: number) => /\s/.test(original.charAt(at));
  const wordStart = (at: number) => {
    let from = at;
    while (from > 0 && !space(from - 1)) {
      from -= 1;
    }
    return from;
  };
  const wordEnd = (at: number) => {
    let to = at;
    while (to < original.length && !space(to)) {
      to += 1;
    }
    return to;
  };
  // Whole words. A change of whole words or in a gap (a break, an insertion, a deleted word)
  // takes the word on each side too, so the line shows the words around it.
  let from = wordStart(start);
  let to = wordEnd(end);
  const leftAtGap = start === 0 || space(start - 1) || space(start);
  const rightAtGap = end === original.length || space(end) || space(end - 1);
  if (start === end || (leftAtGap && rightAtGap)) {
    if (from === start) {
      let gap = from;
      while (gap > 0 && space(gap - 1)) {
        gap -= 1;
      }
      from = wordStart(gap);
    }
    if (to === end) {
      let gap = to;
      while (gap < original.length && space(gap)) {
        gap += 1;
      }
      to = wordEnd(gap);
    }
  }
  const flat = (text: string) => showSplits(text).replace(/\n/g, ' ¶ ').replace(/[ \t]+/g, ' ').replace(/ ¶ ¶ /g, ' ¶ ').trim();
  return {
    before: flat(original.slice(from, to)),
    after: flat(original.slice(from, start) + inserted + original.slice(end, to)),
  };
}

/** A change's edges (one Place, or Start and End) and how it reads. */
export function edgeViewOf(original: string, start: number, end: number, zeroLength: boolean, inserted: string): EdgeView {
  return {
    edges: zeroLength
      ? [edgeAt(original, 'Place', start)]
      : [edgeAt(original, 'Start', start), edgeAt(original, 'End', end)],
    result: resultLine(original, start, end, inserted),
  };
}

/** The range of a change after the nudges, as a replacement by `text`. */
export const replaced = (context: KindContext, text: string): TextMutationRange => ({
  kind: 'replace',
  start: context.start,
  end: context.end,
  replacementText: text,
});
