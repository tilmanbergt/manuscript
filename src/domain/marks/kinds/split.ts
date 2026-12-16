import type {ReviewChange} from '../../markerTypes';
import {SPLIT_SHOWN, SPLIT_SIGN} from '../../paragraphMarks';
import {edgeViewOf, replaced, type KindContext, type Resolved} from './common';

/** A paragraph break on its own: the split sign, shown as a paragraph end. Pure. */
export function resolveSplit(change: ReviewChange, context: KindContext): Resolved {
  return {
    state: 'ready',
    change: {...change, edgeView: edgeViewOf(context.original, context.start, context.end, true, '\n')},
    shown: replaced(context, SPLIT_SHOWN),
    applied: replaced(context, SPLIT_SIGN),
  };
}
