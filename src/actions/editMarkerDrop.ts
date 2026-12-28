import type {
  EditMarkerPreview,
  ReviewChange,
} from '../domain/markerTypes';
import type {ToDecideItem} from '../domain/marks/toDecide';
import {dropEdit} from '../domain/note/plans/marks';
import {plural} from '../domain/plural';
import {logEditMarker} from '../utils/editMarkerLog';
import {logWarn} from '../utils/log';
import type {NoteChange} from './note/changeNote';
import {writeEdit} from './note/noteWriter';
import {onWritten, type PlanOn} from './note/planContext';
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

type OnPage = {page: number; penIds: string[]; eraseHandwriting: boolean; markerNums?: number[]};

/** Takes tagged texts and strokes off the page (`dropEdit`), then marks the tagged texts dropped. */
async function planDrop(on: PlanOn, {page, penIds, eraseHandwriting, markerNums = []}: OnPage) {
  const context = {pages: await on.pages([page]), penEntries: await penEditEntries(penIds)};
  const {edit, strokes} = dropEdit(context, page, markerNums, eraseHandwriting);
  const count = edit.remove.length;
  logEditMarker('drop', {penIds, markerNums, count, eraseHandwriting});
  const finish = () => markPenEditsDropped(penIds).catch(error => logWarn('EditMarkerActions', 'pen edits not marked dropped', error));
  return {edit, pages: context.pages, strokes, count, finish};
}

/** Takes tagged texts with their handwriting off the page now, because their text stands elsewhere. */
export async function erasePenEdits(notePath: string, page: number, ids: string[]): Promise<{backupPath: string | null}> {
  const {edit, count, finish} = await planDrop(onWritten(notePath), {page, penIds: ids, eraseHandwriting: true});
  const {backupPath} = await writeEdit(notePath, edit);
  await finish();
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
export function dropChange({base}: EditMarkerPreview, items: DropItem[], eraseHandwriting: boolean): NoteChange {
  if (!base || items.length === 0) {
    throw new Error('Nothing here can be dropped.');
  }
  const {notePath, page} = base;
  const penIds = [...new Set(items.map(item => item.penEditId).filter((id): id is string => !!id))];
  const markerNums = items.flatMap(item => (item.penEditId ? [] : item.markerNums ?? []));
  const markCount = items.filter(item => !item.penEditId).length;
  return {
    notePath,
    failure: 'Could not drop them from the page.',
    marks: [{page, gone: items}],
    plan: async on => {
      const {edit, pages, strokes, count, finish} = await planDrop(on, {page, penIds, eraseHandwriting, markerNums});
      const parts = [penIds.length > 0 ? plural(penIds.length, 'tagged text') : null, strokes > 0 ? plural(markCount, 'mark') : null].filter(Boolean);
      const kept = penIds.length > 0 && !eraseHandwriting ? ' Your handwriting stays.' : '';
      return {
        edit,
        pages,
        finish: async ({backupPath}) => {
          await finish();
          return count > 0
            ? {message: `Dropped ${parts.join(' and ')}.${kept}`, backupPath}
            : {message: 'Nothing was dropped: the strokes are no longer on the page.', backupPath: null};
        },
      };
    },
  };
}
