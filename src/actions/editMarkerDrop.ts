import type {
  EditMarkerPreview,
  ReviewChange,
} from '../domain/markerTypes';
import type {ToDecideItem} from '../domain/marks/toDecide';
import {dropEdit} from '../domain/note/plans/marks';
import {plural} from '../domain/plural';
import {withBackup} from '../domain/userMessage';
import {logEditMarker} from '../utils/editMarkerLog';
import {logWarn} from '../utils/log';
import {readPages} from './note/noteReader';
import {writeEdit} from './note/noteWriter';
import {markPenEditsDropped, penEditEntries} from './penEditReview';

/**
 * Something the review can drop from the page (technical-design-pen-edits-2.md §7): a pen edit,
 * or a plain mark's strokes. Strokes away from every textbox may be the user's own handwriting and
 * are never droppable.
 */
export type DropItem = {penEditId?: string; markerNums?: number[]};

export function dropItemOfToDecide(item: ToDecideItem): DropItem | null {
  if (item.penEditId !== undefined) {
    return {penEditId: item.penEditId};
  }
  return (item.removableNums?.length ?? 0) > 0
    ? {markerNums: item.removableNums}
    : null;
}

export function dropItemOfChange(
  change: ReviewChange,
): DropItem | null {
  if (change.owner) {
    return {penEditId: change.owner.penEditId};
  }
  return change.strokes.length > 0
    ? {markerNums: change.strokes}
    : null;
}

/** What dropping took off the page. */
type Dropped = {backupPath: string | null; strokes: number; count: number};

/** Takes tagged texts and strokes off the page (`dropEdit`), then marks the tagged texts dropped. */
async function dropFromPage(
  notePath: string,
  page: number,
  penIds: string[],
  eraseHandwriting: boolean,
  markerNums: number[] = [],
): Promise<Dropped> {
  const context = {pages: await readPages(notePath, [page]), penEntries: await penEditEntries(penIds)};
  const {edit, strokes} = dropEdit(context, page, markerNums, eraseHandwriting);
  const count = edit.remove.length;
  logEditMarker('drop', {penIds, markerNums, count, eraseHandwriting});
  const {backupPath} = await writeEdit(notePath, edit);
  await markPenEditsDropped(penIds).catch(error => logWarn('EditMarkerActions', 'pen edits not marked dropped', error));
  return {backupPath, strokes, count};
}

/** Takes tagged texts with their handwriting off the page, because their text stands elsewhere now. */
export async function erasePenEdits(notePath: string, page: number, ids: string[]): Promise<{backupPath: string | null}> {
  const {backupPath, count} = await dropFromPage(notePath, page, ids, true);
  if (count === 0) {
    throw new Error('The handwriting is no longer where it was.');
  }
  return {backupPath};
}

/**
 * Drops changes from the page without applying them. Always: a pen edit's badges and numbers and
 * its mark (a strike left behind would read as a delete next time), and a plain mark's strokes.
 * With `eraseHandwriting`, also the tagged handwriting; when Settings asks for backups, a backup
 * holding it is written first (its stored strokes and picture stay in the plugin folder anyway).
 * Never deletes textboxes; the text of the textboxes is not touched.
 */
export async function dropItems(
  preview: EditMarkerPreview,
  items: DropItem[],
  eraseHandwriting: boolean,
): Promise<{message: string}> {
  const base = preview.base;
  if (!base || items.length === 0) {
    throw new Error('Nothing here can be dropped.');
  }
  const penIds = [...new Set(items.map(item => item.penEditId).filter((id): id is string => !!id))];
  const markerNums = items.flatMap(item => (item.penEditId ? [] : item.markerNums ?? []));
  const {backupPath, strokes, count} = await dropFromPage(base.notePath, base.page, penIds, eraseHandwriting, markerNums);
  const markCount = items.filter(item => !item.penEditId).length;
  const parts = [
    penIds.length > 0 ? plural(penIds.length, 'tagged text') : null,
    strokes > 0 ? plural(markCount, 'mark') : null,
  ].filter(Boolean);
  const kept = penIds.length > 0 && !eraseHandwriting ? ' Your handwriting stays.' : '';
  return {
    message:
      count > 0
        ? withBackup(`Dropped ${parts.join(' and ')}.${kept}`, backupPath)
        : 'Nothing was dropped: the strokes are no longer on the page.',
  };
}
