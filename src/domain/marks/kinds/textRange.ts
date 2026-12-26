import type {ReviewChange} from '../../markerTypes';
import {edgeViewOf, penTextFor, placeholder, replaced, type KindContext, type Resolved} from './common';

/**
 * Delete and replace (a strike, two verticals, a loop, a slash): a plain mark removes its range;
 * a mark with tagged text puts the text in its place once it is recognized, and shows a
 * placeholder until then. Pure.
 */
export function resolveTextRange(change: ReviewChange, context: KindContext): Resolved {
  const {original, start, end} = context;
  const view = (inserted: string) => edgeViewOf(original, start, end, false, inserted);
  if (!change.owner) {
    const range = {...change.range, start, end};
    return {state: 'ready', change: {...change, edgeView: view(range.replacementText ?? '')}, shown: range, applied: range};
  }
  const {status, text} = penTextFor(change, context.penStates);
  const shown = text || placeholder('replacement', change.owner.number, status);
  const resolved: ReviewChange = {
    ...change,
    penStatus: status,
    replacementText: text || undefined,
    replacedText: original.slice(start, end),
    edgeView: view(shown),
  };
  return status === 'ready'
    ? {state: 'ready', change: resolved, shown: replaced(context, text), applied: replaced(context, text)}
    : {state: 'waiting', change: resolved, shown: {...replaced(context, shown), pending: true}};
}
