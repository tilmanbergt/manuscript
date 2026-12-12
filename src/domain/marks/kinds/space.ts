import type {ReviewChange} from '../../markerTypes';
import {edgeViewOf, replaced, type KindContext, type Resolved} from './common';

/** A caret with a cross: a space put in at its place. Pure. */
export function resolveSpace(change: ReviewChange, context: KindContext): Resolved {
  const range = replaced(context, ' ');
  return {
    state: 'ready',
    change: {...change, edgeView: edgeViewOf(context.original, context.start, context.end, true, ' ')},
    shown: range,
    applied: range,
  };
}
