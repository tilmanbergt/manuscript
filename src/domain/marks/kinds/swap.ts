import {shiftSwapZones, type EdgeShift} from '../../edgeShift';
import type {Change, EdgeView, ReviewChange, TextMutationRange} from '../../markerTypes';
import {composeSwap, type ChangeNearSwap} from '../../swapText';
import {edgeAt, resultLine, type RowOptions} from './common';

/**
 * Swaps (technical-design-swap-space-marks.md §6.2): the changes inside each part are made
 * first, then the parts change places. Their three edges move with the user's nudges
 * (technical-design-manuscript.md §4.4). Runs after the changes inside textboxes, because it
 * takes theirs. Pure.
 */

/** A change's range with the change it belongs to, so a swap can take the ones inside it. */
export type TaggedRange = TextMutationRange & {opId: string};

/** The ranges of every textbox (by uuid) as the review shows them and as Apply makes them. */
export type TextboxRanges = {shown: Map<string, TaggedRange[]>; applied: Map<string, TaggedRange[]>};

export type SwapOutcome =
  | {state: 'ready' | 'waiting'; change: ReviewChange}
  | {state: 'leftOut'; change: ReviewChange; reason: string};

/**
 * Every swap resolved against the other changes of its textbox. A ready swap's range takes the
 * place of the changes inside it in `ranges` (updated in place); `insideSwap` names, for each of
 * those, its swap.
 */
export function resolveSwaps(
  swaps: Change[],
  originals: Map<string, string>,
  ranges: TextboxRanges,
  plainShifts: Record<string, EdgeShift>,
  rowOptions: RowOptions,
): {outcomes: SwapOutcome[]; insideSwap: Map<string, string>} {
  const swapIds = new Set(swaps.map(swap => swap.id));
  const zonesOf = new Map(
    swaps.flatMap(swap =>
      swap.swap ? [[swap.id, shiftSwapZones(swap.swap.zones, plainShifts[swap.id], (originals.get(swap.uuid) ?? '').length)] as const] : [],
    ),
  );
  const outcomes: SwapOutcome[] = [];
  const insideSwap = new Map<string, string>();
  for (const swap of swaps) {
    const info = swap.swap;
    const zones = zonesOf.get(swap.id);
    if (!info || !zones) {
      continue;
    }
    const uuid = swap.uuid;
    const original = originals.get(uuid) ?? '';
    const change: ReviewChange = {...swap, textStart: swap.range.start};
    const overlaps = swaps.some(other => {
      const otherZones = zonesOf.get(other.id);
      return other.id !== swap.id && other.uuid === uuid && !!otherZones && otherZones.a0 < zones.b1 && zones.a0 < otherZones.b1;
    });
    const edges: EdgeView = {
      edges: [edgeAt(original, 'Start of A', zones.a0), edgeAt(original, 'A | B', zones.a1), edgeAt(original, 'End of B', zones.b1)],
      result: '',
    };
    const shown = ranges.shown.get(uuid) ?? [];
    const applied = ranges.applied.get(uuid) ?? [];
    const near: ChangeNearSwap[] = shown
      .filter(range => !swapIds.has(range.opId))
      .map(range => {
        const ready = applied.find(item => item.opId === range.opId);
        return {
          id: range.opId,
          start: range.start,
          end: range.end,
          text: ready ? (ready.kind === 'replace' ? ready.replacementText ?? '' : '') : '',
          ready: !!ready,
        };
      });
    const fixCase = rowOptions[swap.id]?.fixCase ?? info.fixCase;
    const result = overlaps
      ? ({kind: 'conflict', reason: 'Swaps overlap: draw them one after the other.'} as const)
      : composeSwap(original, zones, near, fixCase);
    if (result.kind === 'conflict') {
      outcomes.push({state: 'leftOut', change, reason: result.reason});
      continue;
    }
    if (result.kind === 'waiting') {
      outcomes.push({state: 'waiting', change: {...change, swap: {...info, zones, fixCase, waitingFor: result.waitingIds}, edgeView: edges}});
      continue;
    }
    const inner = new Set(result.innerIds);
    inner.forEach(id => insideSwap.set(id, swap.id));
    const composed: TaggedRange = {kind: 'replace', start: zones.a0, end: zones.b1, replacementText: result.text, opId: swap.id};
    ranges.shown.set(uuid, [...shown.filter(range => !inner.has(range.opId)), composed]);
    ranges.applied.set(uuid, [...applied.filter(range => !inner.has(range.opId)), composed]);
    outcomes.push({
      state: 'ready',
      change: {
        ...change,
        replacementText: result.text,
        swap: {...info, zones, fixCase, capsAvailable: result.capsAvailable},
        edgeView: {...edges, result: resultLine(original, zones.a0, zones.b1, result.text)},
      },
    });
  }
  return {outcomes, insideSwap};
}
