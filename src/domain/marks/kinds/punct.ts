import type {ReviewChange} from '../../markerTypes';
import {placePunctuation} from '../../punctText';
import {edgeViewOf, type KindContext, type Resolved} from './common';

/**
 * A caret with a filled circle: the punctuation read in it (or the user's quick pick) put in
 * with the spaces it needs. A circle not read waits for the pick; a place where the mark can't
 * go is left out with why. Pure.
 */
export function resolvePunct(change: ReviewChange, context: KindContext): Resolved {
  const info = change.punct;
  const {original, start, end} = context;
  if (!info) {
    return {state: 'leftOut', reason: 'No punctuation read.'};
  }
  const picked = context.row?.char;
  const char = picked ?? info.char;
  if (!char) {
    return {
      state: 'waiting',
      change: {
        ...change,
        uncertain: "The mark in the circle wasn't read: tap the one it is.",
        edgeView: edgeViewOf(original, start, end, true, '‹?›'),
      },
      shown: {kind: 'replace', start, end, replacementText: '‹?›', pending: true},
    };
  }
  const place = placePunctuation(original, start, info.mode, char);
  if (place.kind === 'refused') {
    return {state: 'leftOut', reason: place.reason};
  }
  const placed = {
    kind: 'replace' as const,
    start: place.start,
    end: place.end,
    replacementText: place.text,
    ...(place.joins ? {joins: true} : {}),
  };
  const uncertain = picked ? undefined : info.tie ? 'The mark could be a comma or an apostrophe: check it.' : change.uncertain;
  const resolved: ReviewChange = {
    ...change,
    textStart: place.start,
    punct: {...info, char, source: picked ? 'picked' : info.source},
    edgeView: edgeViewOf(original, place.start, place.end, place.start === place.end, place.text),
  };
  if (uncertain) {
    resolved.uncertain = uncertain;
  } else {
    delete resolved.uncertain;
  }
  return {
    state: 'ready',
    change: resolved,
    shown: placed,
    applied: placed,
  };
}
