import type {Change, ChangeKind, ReviewChange} from '../../markerTypes';
import type {MarginSign, SignShape} from '../../pageView/marginSigns';
import {JOIN_NAME, MARK_NAME} from '../markNames';
import {resolveCloseUp} from './closeUp';
import type {KindContext, Resolved} from './common';
import {resolveInsert} from './insert';
import {resolvePunct} from './punct';
import {resolveSpace} from './space';
import {resolveSplit} from './split';
import {resolveTextRange} from './textRange';

/**
 * The catalogue of kinds of change (technical-design-consolidation-package-3.md §4.2): for each,
 * how the review names it, its sign in the page's margin, whether it is a place rather than a
 * range, and how it is resolved inside its textbox. Swaps, joins and new paragraphs have no
 * `resolve`: they are resolved after the others (`swap.ts`, `join.ts`, `insert.ts`), as they take
 * the others' results. A new kind gets one line here. Pure.
 */

export type KindInfo = {
  /** The kind's name for one change, without its number ("Replace letter", "Insert \",\""). */
  name: (change: Change) => string;
  /** Its name is followed by the tagged text's number ("Replace 2"). */
  numbered: boolean;
  sign: (change: Change) => MarginSign;
  /** A place, not a range: one edge ("Place") in Adjust. */
  zeroLength: boolean;
  resolve?: (change: ReviewChange, context: KindContext) => Resolved;
};

/** Tagged text: a circle with its number, the pin for "Insert right here", "?" without a number. */
const numberSign = (change: Change): MarginSign => {
  const number = change.owner?.number;
  return {type: 'number', label: number !== null && number !== undefined ? String(number) : change.owner?.here ? '•' : '?'};
};

const shape = (name: SignShape) => (): MarginSign => ({type: 'shape', shape: name});

/** A change with tagged text shows its number, whatever its kind. */
const ownSign = (plain: (change: Change) => MarginSign) => (change: Change) => (change.owner ? numberSign(change) : plain(change));

export const KINDS: Record<ChangeKind, KindInfo> = {
  delete: {
    name: change => (change.letter ? 'Delete letter' : 'Delete'),
    numbered: false,
    sign: ownSign(change => ({type: 'shape', shape: change.letter ? 'slash' : 'strike'})),
    zeroLength: false,
    resolve: resolveTextRange,
  },
  replace: {
    name: change => (change.letter ? 'Replace letter' : 'Replace'),
    numbered: true,
    sign: numberSign,
    zeroLength: false,
    resolve: resolveTextRange,
  },
  insert: {
    name: () => MARK_NAME.caret,
    numbered: true,
    sign: numberSign,
    zeroLength: true,
    resolve: resolveInsert,
  },
  newParagraph: {
    name: () => 'New paragraph',
    numbered: true,
    sign: numberSign,
    zeroLength: true,
  },
  split: {name: () => MARK_NAME.step, numbered: false, sign: ownSign(shape('step')), zeroLength: true, resolve: resolveSplit},
  space: {name: () => MARK_NAME.space, numbered: false, sign: ownSign(shape('caretCross')), zeroLength: true, resolve: resolveSpace},
  punct: {
    name: change => (change.punct?.char ? `Insert "${change.punct.char}"` : MARK_NAME.punct),
    numbered: false,
    sign: ownSign(shape('caretDot')),
    zeroLength: true,
    resolve: resolvePunct,
  },
  closeUp: {
    name: change => (change.closeUp?.wrap ? `${JOIN_NAME} lines` : MARK_NAME.closeUp),
    numbered: false,
    sign: ownSign(shape('arc')),
    zeroLength: false,
    resolve: resolveCloseUp,
  },
  swap: {name: () => MARK_NAME.swap, numbered: false, sign: ownSign(shape('swap')), zeroLength: false},
  join: {name: () => `${JOIN_NAME} paragraphs`, numbered: false, sign: ownSign(shape('arcs')), zeroLength: false},
};

/** How the review names one change in a line of text: "Delete", "Replace 2", "Insert 3", "New paragraph 4". */
export function changeLabel(change: Change): string {
  const info = KINDS[change.kind];
  const name = info.name(change);
  const number = change.owner?.number;
  return info.numbered && typeof number === 'number' ? `${name} ${number}` : name;
}

/**
 * The panel's title for one change (technical-design-replace-panel.md §2): its name, and for
 * tagged text the circle it has on the page (its number, "?" or the pin) in front of it, so the
 * number never reads as part of the name ("letter 1").
 */
export function changeTitle(change: Change): {sign: MarginSign | null; name: string} {
  const sign = change.owner ? KINDS[change.kind].sign(change) : null;
  return {sign: sign?.type === 'number' ? sign : null, name: KINDS[change.kind].name(change)};
}

/** Each side of a change line keeps at most this many characters. */
const CHANGE_LINE_SIDE = 24;

function quoted(text: string): string {
  const flat = text.replace(/\s+/g, ' ');
  if (flat.length <= CHANGE_LINE_SIDE) {
    return `"${flat}"`;
  }
  const half = Math.floor((CHANGE_LINE_SIDE - 1) / 2);
  return `"${flat.slice(0, half)}…${flat.slice(flat.length - half)}"`;
}

/**
 * What a change does, in one line under the panel's title (technical-design-replace-panel.md §1,
 * technical-design-review-clarity.md §1): a replacement the text it takes out and puts in
 * (`"n" → "ne"`), every other ready change the words it touches before and after
 * (`"woords" → "words"`, a swap `"big red" → "red big"`; `removes "big"` when nothing is left,
 * `adds "very"` when nothing was there). Long text is shortened in the middle.
 * Null before the change is ready (tagged text being read, a punctuation not picked).
 */
export function changeLine(change: ReviewChange): string | null {
  if (change.kind === 'replace' && change.replacementText && change.replacedText !== undefined) {
    return `${quoted(change.replacedText)} → ${quoted(change.replacementText)}`;
  }
  const outline = change.outline;
  if (!outline || outline.before === outline.after) {
    return null;
  }
  if (!outline.after) {
    return `removes ${quoted(outline.before)}`;
  }
  if (!outline.before) {
    return `adds ${quoted(outline.after)}`;
  }
  return `${quoted(outline.before)} → ${quoted(outline.after)}`;
}
