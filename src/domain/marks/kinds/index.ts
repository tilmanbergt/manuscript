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
  label: (change: Change) => string;
  sign: (change: Change) => MarginSign;
  /** A place, not a range: one edge ("Place") in Adjust. */
  zeroLength: boolean;
  resolve?: (change: ReviewChange, context: KindContext) => Resolved;
};

const numbered = (label: string, number: number | null | undefined) => (typeof number === 'number' ? `${label} ${number}` : label);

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
    label: change => (change.letter ? 'Delete letter' : 'Delete'),
    sign: ownSign(change => ({type: 'shape', shape: change.letter ? 'slash' : 'strike'})),
    zeroLength: false,
    resolve: resolveTextRange,
  },
  replace: {
    label: change => numbered(change.letter ? 'Replace letter' : 'Replace', change.owner?.number),
    sign: numberSign,
    zeroLength: false,
    resolve: resolveTextRange,
  },
  insert: {
    label: change => numbered(MARK_NAME.caret, change.owner?.number),
    sign: numberSign,
    zeroLength: true,
    resolve: resolveInsert,
  },
  newParagraph: {
    label: change => numbered('New paragraph', change.owner?.number),
    sign: numberSign,
    zeroLength: true,
  },
  split: {label: () => MARK_NAME.step, sign: ownSign(shape('step')), zeroLength: true, resolve: resolveSplit},
  space: {label: () => MARK_NAME.space, sign: ownSign(shape('caretCross')), zeroLength: true, resolve: resolveSpace},
  punct: {
    label: change => (change.punct?.char ? `Insert "${change.punct.char}"` : MARK_NAME.punct),
    sign: ownSign(shape('caretDot')),
    zeroLength: true,
    resolve: resolvePunct,
  },
  closeUp: {
    label: change => (change.closeUp?.wrap ? `${JOIN_NAME} lines` : MARK_NAME.closeUp),
    sign: ownSign(shape('arc')),
    zeroLength: false,
    resolve: resolveCloseUp,
  },
  swap: {label: () => MARK_NAME.swap, sign: ownSign(shape('swap')), zeroLength: false},
  join: {label: () => `${JOIN_NAME} paragraphs`, sign: ownSign(shape('arcs')), zeroLength: false},
};

/** How the review names one change: "Delete", "Replace 2", "Insert 3", "New paragraph 4". */
export function changeLabel(change: Change): string {
  return KINDS[change.kind].label(change);
}
