import {cloneRect} from '../geometry';
import {buildParagraphResult} from '../markerDiff';
import {applyTextMutationRanges} from '../markerText';
import {insertModeAt, shiftSpans, type EdgeShift} from '../edgeShift';
import type {
  Change,
  EditMarkerApplyPlan,
  EditMarkerPreview,
  InsertionPlan,
  MarkerPreviewBase,
  NewParagraphDraft,
  PenTextState,
  ReviewChange,
  TextMutationPlan,
  TextMutationRange,
} from '../markerTypes';
import {closeUpConflicts} from './kinds/closeUp';
import {changeOutline, penTextNow, type RowOptions} from './kinds/common';
import {KINDS} from './kinds';
import {newParagraphOf} from './kinds/insert';
import {resolveJoins} from './kinds/join';
import {resolveSwaps, type TaggedRange, type TextboxRanges} from './kinds/swap';
import {leftOutItem, type ToDecideItem} from './toDecide';

/**
 * The review of a page assembled from its analysis and the pen edits' current text
 * (technical-design-consolidation-package-3.md §4.3). The analysis (reading the page, measuring
 * words) runs once; this runs again whenever a recognition finishes, the user corrects a text,
 * nudges an edge or makes a choice in a row, so the review updates without measuring again.
 *
 * 1. Every change's range after the nudges. 2. Each change inside a textbox resolved by its
 * kind (`kinds/`). 3. Swaps. 4. Joins. 5. The paragraphs as they will read, the new paragraphs,
 * the apply plan, To decide with the changes left out, and the changes in reading order.
 *
 * Only ready changes go into the apply plan. A pen edit still recognizing or without text stays
 * on the page for a later pass, and its marks are not removed.
 */

export type {RowOptions};

/**
 * Every change's range after the user's edge nudges (technical-design-pen-edits-2.md §6): a pen
 * edit's stored with it, a plain mark's in `plainShifts` (kept while the review is open). Ranges
 * of one textbox are moved together so none runs into another. A swap keeps its place; the
 * changes inside it are made first (`kinds/swap.ts`).
 */
function shiftedRanges(
  base: MarkerPreviewBase,
  penStates: Record<string, PenTextState>,
  plainShifts: Record<string, EdgeShift>,
): Map<string, {start: number; end: number}> {
  const result = new Map<string, {start: number; end: number}>();
  for (const textbox of base.textboxes) {
    const changes = base.changes.filter(change => change.uuid === textbox.uuid && change.kind !== 'swap');
    const spans = shiftSpans(
      textbox.originalText.length,
      changes.map(change => ({
        start: change.range.start,
        end: change.range.end,
        zeroLength: KINDS[change.kind].zeroLength,
        shift: change.owner ? penStates[change.owner.penEditId]?.edges : plainShifts[change.id],
      })),
    );
    changes.forEach((change, index) => result.set(change.id, spans[index]));
  }
  return result;
}

/**
 * Where a new paragraph comes in reading order: right after the textbox above it (or before the
 * one below it) when that textbox has changes too, else between the changed textboxes by height.
 */
function newParagraphOrder(base: MarkerPreviewBase, draft: NewParagraphDraft): number {
  const insertion = base.insertions.find(item => `insert:${item.penEditId}` === draft.opId);
  const index = (num: number | null) => (num === null ? -1 : base.textboxes.findIndex(textbox => textbox.numInPage === num));
  const above = index(draft.aboveNumInPage);
  if (above >= 0) {
    return above + 0.5;
  }
  const below = index(draft.belowNumInPage);
  if (below >= 0) {
    return below - 0.5;
  }
  const y = insertion?.aboveRect?.bottom ?? insertion?.belowRect?.top ?? Infinity;
  const next = base.textboxes.findIndex(textbox => textbox.textRect.top > y);
  return (next < 0 ? base.textboxes.length : next) - 0.5;
}

/** The words a ready change touches, before and after (the panel's line). */
function outlineOf(original: string, applied: TextMutationRange): {before: string; after: string} {
  return changeOutline(original, applied.start, applied.end, applied.kind === 'replace' ? applied.replacementText ?? '' : '');
}

export function assembleMarkerPreview(
  base: MarkerPreviewBase,
  penStates: Record<string, PenTextState>,
  fontWarning: string | null = null,
  plainShifts: Record<string, EdgeShift> = {},
  rowOptions: RowOptions = {},
): EditMarkerPreview {
  const originals = new Map(base.textboxes.map(textbox => [textbox.uuid, textbox.originalText]));
  const shifted = shiftedRanges(base, penStates, plainShifts);
  const blocked = closeUpConflicts(base.changes);
  const ranges: TextboxRanges = {shown: new Map(), applied: new Map()};
  const add = (map: Map<string, TaggedRange[]>, change: Change, range: TaggedRange) =>
    map.set(change.uuid, [...(map.get(change.uuid) ?? []), range]);
  const changes: ReviewChange[] = [];
  const ready: ReviewChange[] = [];
  const leftOut: Array<{change: ReviewChange; reason: string}> = [];
  let pendingCount = 0;

  // 2. Each change inside a textbox, by its kind.
  for (const change of base.changes) {
    const resolve = KINDS[change.kind].resolve;
    if (!resolve) {
      continue;
    }
    const original = originals.get(change.uuid) ?? '';
    const {start, end} = shifted.get(change.id) ?? change.range;
    const placed: ReviewChange = {
      ...change,
      textStart: start,
      ...(change.insertMode ? {insertMode: insertModeAt(original, start, change.insertMode)} : {}),
    };
    const reason = blocked.get(change.id);
    const resolved = reason
      ? ({state: 'leftOut', reason} as const)
      : resolve(placed, {original, start, end, penStates, row: rowOptions[change.id]});
    if (resolved.state === 'leftOut') {
      leftOut.push({change: placed, reason: resolved.reason});
      continue;
    }
    const outlined = resolved.state === 'ready' ? {...resolved.change, outline: outlineOf(original, resolved.applied)} : resolved.change;
    changes.push(outlined);
    add(ranges.shown, change, {...resolved.shown, opId: change.id});
    if (resolved.state === 'ready') {
      ready.push(outlined);
      add(ranges.applied, change, {...resolved.applied, opId: change.id});
    } else {
      pendingCount += 1;
    }
  }

  // 3. Swaps: the changes inside each part first, then the parts change places.
  const swaps = resolveSwaps(
    base.changes.filter(change => change.kind === 'swap'),
    originals,
    ranges,
    plainShifts,
    rowOptions,
  );
  const swapsLeftOut: typeof leftOut = [];
  for (const outcome of swaps.outcomes) {
    if (outcome.state === 'leftOut') {
      swapsLeftOut.push(outcome);
      continue;
    }
    const zones = outcome.change.swap?.zones;
    const outlined =
      outcome.state === 'ready' && zones
        ? {
            ...outcome.change,
            outline: changeOutline(originals.get(outcome.change.uuid) ?? '', zones.a0, zones.b1, outcome.change.replacementText ?? ''),
          }
        : outcome.change;
    changes.push(outlined);
    if (outcome.state === 'ready') {
      ready.push(outlined);
    }
  }
  changes.forEach((change, index) => {
    const swapId = swaps.insideSwap.get(change.id);
    if (swapId) {
      changes[index] = {...change, insideSwap: swapId};
    }
  });

  // 4. Each changed textbox's new text; joins then put the lower paragraph's text into the upper one.
  const texts = new Map<string, string>();
  for (const textbox of base.textboxes) {
    if (ranges.shown.has(textbox.uuid)) {
      texts.set(textbox.uuid, applyTextMutationRanges(textbox.originalText, ranges.applied.get(textbox.uuid) ?? []));
    }
  }
  const order = new Map(base.textboxes.map((textbox, index) => [textbox.uuid, index]));
  const joins = resolveJoins(
    base.changes.filter(change => change.kind === 'join'),
    order,
    originals,
    texts,
    base.insertions,
    rowOptions,
  );
  for (const outcome of joins.outcomes) {
    if (outcome.state === 'leftOut') {
      leftOut.push(outcome);
      continue;
    }
    changes.push(outcome.change);
    ready.push(outcome.change);
  }

  // 5. The plan, the new paragraphs, To decide and the changes in reading order.
  const textMutations: TextMutationPlan[] = base.textboxes.flatMap(textbox => {
    const nextText = texts.get(textbox.uuid);
    // The new height is measured when the change is applied.
    return nextText !== undefined && nextText !== textbox.originalText
      ? [{...textbox, nextText, nextTextRect: cloneRect(textbox.textRect)}]
      : [];
  });
  const insertions: InsertionPlan[] = [];
  const newParagraphs: NewParagraphDraft[] = [];
  const paragraphOrder = new Map<string, number>();
  for (const insertion of base.insertions) {
    const made = newParagraphOf(insertion, penStates);
    changes.push(made.change);
    newParagraphs.push(made.draft);
    paragraphOrder.set(made.change.id, newParagraphOrder(base, made.draft));
    if (made.plan) {
      ready.push(made.change);
      insertions.push(made.plan);
    } else {
      pendingCount += 1;
    }
  }

  const shownStrokes = new Set(changes.flatMap(change => change.strokes));
  // Strokes a change took along (a loop, a vertical) have their own refusal: not shown then.
  // Tagged text waiting for its place carries its text as it reads now, for the page's To decide list.
  const toDecide: ToDecideItem[] = [
    ...base.toDecide.filter(item => item.kind !== 'unclear' || !(item.strokeNums ?? []).every(num => shownStrokes.has(num))),
    ...[...swapsLeftOut, ...leftOut].map(({change, reason}) => leftOutItem(change, reason, base.markPoints, originals.get(change.uuid) ?? '')),
  ].map(item => (item.penEditId ? {...item, newText: penTextNow(penStates[item.penEditId])} : item));
  const penEditIds = ready.flatMap(change => (change.owner ? [change.owner.penEditId] : []));
  const applyPlan: EditMarkerApplyPlan | null =
    textMutations.length > 0 || insertions.length > 0
      ? {
          notePath: base.notePath,
          page: base.page,
          changes: ready,
          recognizedMarkerNums: [...new Set(ready.flatMap(change => change.strokes))],
          textMutations,
          penEditIds,
          insertions,
        }
      : null;

  // Each changed paragraph as it will read (the page view).
  const results: EditMarkerPreview['results'] = {};
  ranges.shown.forEach((shown, uuid) => {
    results[uuid] = {
      ...buildParagraphResult(originals.get(uuid) ?? '', shown),
      changes: new Set(shown.map(range => range.opId)).size,
    };
  });

  // Reading order: by textbox (in the order the analysis read them), then by place.
  const placeOf = (change: ReviewChange) => ({
    order: paragraphOrder.get(change.id) ?? order.get(change.uuid) ?? base.textboxes.length,
    at: change.kind === 'swap' && change.swap ? change.swap.zones.a0 : change.textStart,
  });
  const inReadingOrder = changes
    .map(change => ({change, ...placeOf(change)}))
    .sort((left, right) => left.order - right.order || left.at - right.at)
    .map(entry => entry.change);

  return {
    fontWarning,
    changes: inReadingOrder,
    toDecide,
    results,
    newParagraphs,
    joins: joins.done,
    canApply: !!applyPlan,
    applyPlan,
    base,
    penEdits: base.penEdits,
    pendingCount,
  };
}

