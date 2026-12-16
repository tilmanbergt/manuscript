/**
 * What the page view draws, taken from a page's preview (technical-design-page-review.md §4, §14):
 * the page's textboxes, the changed paragraphs' results, the new paragraphs with their neighbours
 * by uuid, the change kinds and margin signs, which pen edits are still being recognized, the To decide items and
 * the notes. Null when the reading has no page text (a page the plugin wrote, not read since).
 * Pure.
 */
import type {EditMarkerPreview} from '../markerTypes';
import {marginSignOf, type MarginSign} from './marginSigns';
import type {NewParagraphResult, PageViewInput} from './pageViewModel';

export type PageViewData = PageViewInput & {
  toDecide: Array<
    Pick<EditMarkerPreview['toDecide'][number], 'key' | 'rect' | 'kind' | 'summary' | 'reason' | 'number' | 'newText' | 'words'>
  >;
  notes: Array<{key: string; kind: 'comment' | 'image'; paragraphUuid: string | null; rect: {left: number; top: number; right: number; bottom: number}}>;
  /** Each change's margin sign (technical-design-page-review.md §17). */
  signs: Record<string, MarginSign>;
};

export function pageViewInputOf(preview: EditMarkerPreview): PageViewData | null {
  if (!preview.pageText) {
    return null;
  }
  const {textboxes} = preview.pageText;
  const uuidOf = (numInPage: number | null) =>
    numInPage === null ? null : textboxes.find(textbox => textbox.numInPage === numInPage)?.uuid ?? null;
  const newParagraphs: NewParagraphResult[] = (preview.newParagraphs ?? []).map(draft => ({
    opId: draft.opId,
    segments: draft.segments.map(segment => ({...segment, op: draft.opId})),
    afterUuid: uuidOf(draft.aboveNumInPage),
    beforeUuid: uuidOf(draft.belowNumInPage),
    left: draft.left,
    width: draft.width,
    fontSize: draft.fontSize,
    fontPath: draft.fontPath,
    bold: draft.bold,
    ...(draft.top !== undefined ? {top: draft.top} : {}),
  }));
  const kindOf = Object.fromEntries(preview.changes.map(change => [change.id, change.kind]));
  const pendingReading = Object.fromEntries(
    preview.changes
      .filter(change => change.penStatus !== undefined && change.penStatus !== 'ready')
      .map(change => [change.id, change.penStatus === 'recognizing']),
  );
  return {
    textboxes,
    results: preview.results,
    newParagraphs,
    kindOf,
    signs: Object.fromEntries(preview.changes.map(change => [change.id, marginSignOf(change)])),
    pendingReading,
    joins: preview.joins ?? [],
    toDecide: preview.toDecide.map(item => ({
      key: item.key,
      rect: item.rect,
      kind: item.kind,
      summary: item.summary,
      reason: item.reason,
      number: item.number,
      words: item.words,
      ...(item.newText ? {newText: item.newText} : {}),
    })),
    notes: (preview.base?.notes ?? []).map(row => ({
      key: row.id,
      kind: row.kind === 'image' ? 'image' : 'comment',
      paragraphUuid: row.at?.uuid ?? null,
      rect: row.rect,
    })),
  };
}
