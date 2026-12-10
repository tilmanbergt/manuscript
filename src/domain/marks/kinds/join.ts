import type {Change, InsertionDraft, ReviewChange} from '../../markerTypes';
import {SPLIT_SIGN} from '../../paragraphMarks';
import {joinParagraphTexts} from '../../paragraphJoin';
import type {RowOptions} from './common';

/**
 * Joins (technical-design-fine-marks.md §7): two arcs put the lower paragraph's text into the
 * upper one, after the changes inside both; the lower textbox is left empty (removed when
 * applied). A chain of joins goes into the first paragraph. A new paragraph between the two or a
 * paragraph break in either leaves the join out. Runs after the swaps. Pure.
 */

export type JoinDone = {opId: string; upperUuid: string; lowerUuid: string; removeHyphen: boolean};

export type JoinOutcome = {state: 'ready'; change: ReviewChange} | {state: 'leftOut'; change: ReviewChange; reason: string};

/**
 * Every join, top to bottom (`order`: the textboxes' reading order). `texts` holds each changed
 * textbox's new text and is updated in place.
 */
export function resolveJoins(
  joins: Change[],
  order: Map<string, number>,
  originals: Map<string, string>,
  texts: Map<string, string>,
  insertions: InsertionDraft[],
  rowOptions: RowOptions,
): {outcomes: JoinOutcome[]; done: JoinDone[]} {
  const holderOf = new Map<string, string>();
  const holder = (uuid: string): string => {
    let at = uuid;
    while (holderOf.has(at)) {
      at = holderOf.get(at) as string;
    }
    return at;
  };
  const textNow = (uuid: string) => texts.get(uuid) ?? originals.get(uuid) ?? '';
  const outcomes: JoinOutcome[] = [];
  const done: JoinDone[] = [];
  for (const join of [...joins].sort((a, b) => (order.get(a.uuid) ?? 0) - (order.get(b.uuid) ?? 0))) {
    const info = join.join;
    if (!info) {
      continue;
    }
    const change: ReviewChange = {...join, textStart: join.range.start};
    const upper = holder(join.uuid);
    const lowerText = textNow(info.belowUuid);
    const upperText = textNow(upper);
    const between = insertions.some(
      insertion => insertion.aboveNumInPage === join.numInPage && insertion.belowNumInPage === info.belowNumInPage,
    );
    const reason = between
      ? 'A new paragraph goes between the two: apply it first, then join.'
      : upperText.includes(SPLIT_SIGN) || lowerText.includes(SPLIT_SIGN)
      ? 'A paragraph break in one of the two paragraphs: apply it first, then join.'
      : null;
    if (reason) {
      outcomes.push({state: 'leftOut', change, reason});
      continue;
    }
    const removeHyphen = !!info.hyphen && (rowOptions[join.id]?.removePunct ?? info.removeHyphen);
    texts.set(upper, joinParagraphTexts(upperText, lowerText, removeHyphen));
    texts.set(info.belowUuid, '');
    holderOf.set(info.belowUuid, upper);
    done.push({opId: join.id, upperUuid: upper, lowerUuid: info.belowUuid, removeHyphen});
    outcomes.push({state: 'ready', change: {...change, join: {...info, removeHyphen}}});
  }
  return {outcomes, done};
}
