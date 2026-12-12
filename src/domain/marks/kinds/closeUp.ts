import type {Change, ReviewChange, TextMutationRange} from '../../markerTypes';
import {edgeViewOf, type KindContext, type Resolved} from './common';

/**
 * An arc: the space between two words removed, and the punctuation at the gap too when the user
 * asks ("Also remove"). Two arcs across a line wrap join the line's end to the next line's start.
 * Pure.
 */
export function resolveCloseUp(change: ReviewChange, context: KindContext): Resolved {
  const info = change.closeUp;
  if (!info) {
    return {state: 'leftOut', reason: 'No gap found.'};
  }
  const removePunct = !!info.punct.text && (context.row?.removePunct ?? info.removePunct);
  const span = removePunct ? {start: info.punct.from, end: info.punct.to} : {start: info.gapStart, end: info.gapEnd};
  const closed: TextMutationRange = {kind: 'replace', ...span, replacementText: '', joins: true};
  return {
    state: 'ready',
    change: {
      ...change,
      textStart: span.start,
      closeUp: {...info, removePunct},
      edgeView: edgeViewOf(context.original, span.start, span.end, false, ''),
    },
    shown: closed,
    applied: closed,
  };
}

const CONTRADICTING = 'Contradicting marks: a space and a close-up at the same gap.';

/**
 * Close-ups that meet another change (technical-design-fine-marks.md §6.5): a close-up yields to
 * any other change at its gap (a strike over it, an insertion or a break in it); with a space mark
 * at the same gap the two contradict each other and both are left out. Swaps are handled by the
 * swap's own composition. Returns the left-out changes by id, with why.
 */
export function closeUpConflicts(changes: Change[]): Map<string, string> {
  const blocked = new Map<string, string>();
  for (const closeUp of changes.filter(change => change.kind === 'closeUp')) {
    for (const other of changes) {
      if (
        other === closeUp ||
        other.kind === 'swap' ||
        other.kind === 'closeUp' ||
        other.uuid !== closeUp.uuid ||
        other.range.start > closeUp.range.end ||
        other.range.end < closeUp.range.start
      ) {
        continue;
      }
      if (other.kind === 'space') {
        blocked.set(closeUp.id, CONTRADICTING);
        blocked.set(other.id, CONTRADICTING);
      } else {
        blocked.set(closeUp.id, 'Another change is at this gap: apply it first, then close up.');
      }
    }
  }
  return blocked;
}
