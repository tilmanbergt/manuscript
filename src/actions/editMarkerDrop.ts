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

/**
 * Drops changes from the page without applying them. Always: a pen edit's badges and numbers and
 * its mark (a strike left behind would read as a delete next time), and a plain mark's strokes.
 * With `eraseHandwriting`, also the tagged handwriting; when Settings asks for backups, a backup
 * holding it is written first (its stored strokes and picture stay in the plugin folder anyway). Reads the page fresh and deletes
 * only strokes still there under a unique number; never textboxes. The dropped pen edits are
 * marked so; the text of the textboxes is not touched.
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
  let pageElements: Element[] = [];
  try {
    pageElements = await readPageElements(base.notePath, base.page);
    const counts = new Map<number, number>();
    pageElements.forEach(element =>
      counts.set(element.numInPage, (counts.get(element.numInPage) ?? 0) + 1),
    );
    const byNum = new Map(
      pageElements.map(element => [element.numInPage, element]),
    );
    const markerNums = items
      .flatMap(item => (item.penEditId ? [] : item.markerNums ?? []))
      .filter(num => {
        const element = byNum.get(num);
        return (
          !!element &&
          counts.get(num) === 1 &&
          isSupportedEditMarkerElement(element) &&
          !isPenEditElement(element)
        );
      });

    const penIds = [
      ...new Set(
        items
          .map(item => item.penEditId)
          .filter((id): id is string => !!id),
      ),
    ];
    const penEntries = await penEditEntries(penIds);
    const penNums = penEditElementNums(
      penIds,
      penEntries,
      pageElements,
      {handwriting: eraseHandwriting, replaceMark: true},
    );

    let backupPath: string | null = null;
    if (eraseHandwriting && penEntries.length > 0) {
      ({backupPath} = await backupBeforeChange(async () => ({
        action: 'edit-markers',
        createdAt: new Date().toISOString(),
        notePath: base.notePath,
        pages: [base.page],
        recognizedOperationCount: 0,
        texts: [],
        penEdits: await penEditBackupData(penEntries),
      })));
    }

    const nums = [...new Set([...markerNums, ...penNums])];
    logEditMarker('drop', {
      penIds,
      markerNums,
      penNums,
      eraseHandwriting,
    });
    // As in apply: save first, so the file the delete works on holds the latest strokes.
    await saveNote('dropping changes');
    await deletePageElements(base.notePath, base.page, nums);
    try {
      await markPenEditsDropped(penIds);
    } catch (error) {
      console.warn(
        '[EditMarkerActions] pen edits not marked dropped',
        String(error),
      );
    }

    const markCount = items.filter(item => !item.penEditId).length;
    const parts = [
      penIds.length > 0 ? plural(penIds.length, 'tagged text') : null,
      markerNums.length > 0 ? plural(markCount, 'mark') : null,
    ].filter(Boolean);
    const kept =
      penIds.length > 0 && !eraseHandwriting ? ' Your handwriting stays.' : '';
    return {
      message:
        nums.length > 0
          ? withBackup(`Dropped ${parts.join(' and ')}.${kept}`, backupPath)
          : 'Nothing was dropped: the strokes are no longer on the page.',
    };
  } finally {
    await recycleElements(pageElements);
  }
}
