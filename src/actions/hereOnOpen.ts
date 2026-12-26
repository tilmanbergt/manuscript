import {withHereInsertions} from '../domain/hereFromIndex';
import type {EditMarkerPreview, PenTextState} from '../domain/markerTypes';
import {peekPenEditIndex} from '../storage/penEditStore';
import {getSettings} from '../storage/settingsFile';
import {knownPageWidth} from './markerPageAnalysis';
import {stateOf} from './penEditReview';

/**
 * When the card opens (technical-design-review-fresh-on-open.md §2): the pages shown from memory
 * get the "here" insertions tagged since they were read - from the index in memory and the
 * readings' own textboxes, with no request to NOTE. Returns the pages as they are shown and, per
 * page, the ids added; those pages are checked first.
 */
export async function withNewParagraphs(
  notePath: string,
  cached: Map<number, EditMarkerPreview>,
): Promise<{pages: Map<number, EditMarkerPreview>; added: Map<number, string[]>; states: Record<string, PenTextState>}> {
  const added = new Map<number, string[]>();
  const states: Record<string, PenTextState> = {};
  if (cached.size === 0) {
    return {pages: cached, added, states};
  }
  const index = await peekPenEditIndex();
  const entries = index.entries.filter(entry => entry.notePath === notePath && entry.placement === 'here' && entry.state === 'active');
  if (entries.length === 0) {
    return {pages: cached, added, states};
  }
  entries.forEach(entry => {
    states[entry.id] = stateOf(entry);
  });
  const width = knownPageWidth(notePath);
  const styles = getSettings().import.structure;
  const pages = new Map<number, EditMarkerPreview>();
  cached.forEach((preview, page) => {
    const result = withHereInsertions(preview, entries, states, width, styles);
    pages.set(page, result.preview);
    if (result.added.length > 0) {
      added.set(page, result.added);
    }
  });
  return {pages, added, states};
}
