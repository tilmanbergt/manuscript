import type {Element} from 'sn-plugin-lib';
import {isSupportedEditMarkerElement} from '../domain/markerStrokes';
import type {
  EditMarkerPreview,
  ReviewChange,
} from '../domain/markerTypes';
import type {ToDecideItem} from '../domain/marks/toDecide';
import {isPenEditElement} from '../domain/penEditTags';
import {plural} from '../domain/plural';
import {withBackup} from '../domain/userMessage';
import {backupBeforeChange} from '../storage/backupFile';
import {deletePageElements, readPageElements, saveNote} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {logEditMarker} from '../utils/editMarkerLog';
import {
  markPenEditsDropped,
  penEditBackupData,
  penEditElementNums,
  penEditEntries,
} from './penEditReview';
import {logWarn} from '../utils/log';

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
type Dropped = {backupPath: string | null; markerNums: number[]; count: number};

/**
 * Takes tagged texts (their badges, numbers and marks; with `eraseHandwriting` their handwriting too)
 * and the strokes `markerNumsOf` names off the page: backup if Settings asks and handwriting goes,
 * save, delete, entries marked dropped. Reads the page fresh and deletes only elements still there
 * under a unique number.
 */
async function dropFromPage(
  notePath: string,
  page: number,
  penIds: string[],
  eraseHandwriting: boolean,
  markerNumsOf: (elements: Element[]) => number[] = () => [],
): Promise<Dropped> {
  let pageElements: Element[] = [];
  try {
    pageElements = await readPageElements(notePath, page);
    const markerNums = markerNumsOf(pageElements);
    const penEntries = await penEditEntries(penIds);
    const penNums = penEditElementNums(penIds, penEntries, pageElements, {handwriting: eraseHandwriting, replaceMark: true});

    let backupPath: string | null = null;
    if (eraseHandwriting && penEntries.length > 0) {
      ({backupPath} = await backupBeforeChange(async () => ({
        action: 'edit-markers',
        createdAt: new Date().toISOString(),
        notePath,
        pages: [page],
        recognizedOperationCount: 0,
        texts: [],
        penEdits: await penEditBackupData(penEntries),
      })));
    }

    const nums = [...new Set([...markerNums, ...penNums])];
    logEditMarker('drop', {penIds, markerNums, penNums, eraseHandwriting});
    // As in apply: save first, so the file the delete works on holds the latest strokes.
    await saveNote('dropping changes');
    await deletePageElements(notePath, page, nums);
    try {
      await markPenEditsDropped(penIds);
    } catch (error) {
      logWarn('EditMarkerActions', 'pen edits not marked dropped', error);
    }
    return {backupPath, markerNums, count: nums.length};
  } finally {
    await recycleElements(pageElements);
  }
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
  const {backupPath, markerNums, count} = await dropFromPage(base.notePath, base.page, penIds, eraseHandwriting, elements => {
    const counts = new Map<number, number>();
    elements.forEach(element => counts.set(element.numInPage, (counts.get(element.numInPage) ?? 0) + 1));
    const byNum = new Map(elements.map(element => [element.numInPage, element]));
    return items
      .flatMap(item => (item.penEditId ? [] : item.markerNums ?? []))
      .filter(num => {
        const element = byNum.get(num);
        return !!element && counts.get(num) === 1 && isSupportedEditMarkerElement(element) && !isPenEditElement(element);
      });
  });
  const markCount = items.filter(item => !item.penEditId).length;
  const parts = [
    penIds.length > 0 ? plural(penIds.length, 'tagged text') : null,
    markerNums.length > 0 ? plural(markCount, 'mark') : null,
  ].filter(Boolean);
  const kept = penIds.length > 0 && !eraseHandwriting ? ' Your handwriting stays.' : '';
  return {
    message:
      count > 0
        ? withBackup(`Dropped ${parts.join(' and ')}.${kept}`, backupPath)
        : 'Nothing was dropped: the strokes are no longer on the page.',
  };
}
