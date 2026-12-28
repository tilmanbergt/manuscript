/**
 * Pictures of tagged text cut from a picture of its page (technical-design-bracket-text.md §8):
 * for text in brackets, which has none from a lasso, and again on "Try again" in the Review. The
 * cut waits on the host queue behind the recognitions queued before it; until then the Review
 * draws the stored strokes and says that the picture is being prepared. What is under way is
 * kept in memory only: after a restart of the plugin nothing is, and the Review offers Try again.
 */
import type {Element} from 'sn-plugin-lib';
import {unionRects} from '../domain/geometry';
import {originalIdOf, storageId, type PenEditEntry} from '../domain/penEditModel';
import {resolvePenEdit} from '../domain/penEditResolve';
import type {Rect} from '../domain/textboxModel';
import {changePenEditIndex, penEditPicturePath, penEditPictureUri, readPenEditIndex, temporaryPicturePath} from '../storage/penEditStore';
import {elementRect} from '../supernote/elementRect';
import {readPageElements} from '../supernote/noteElements';
import {cutNotePictures} from '../supernote/notePicture';
import {recycleElements} from '../supernote/sdkElements';
import {logInfo, logWarn} from '../utils/log';
import {queueHostWork} from './hostWork';

/** Where a text's handwriting is on its page; `id` is the one its data is stored under. */
export type PictureCutPlace = {id: string; rect: Rect};

/** Room around the handwriting in its picture. */
const PICTURE_MARGIN = 12;

/** The stored ids whose picture waits or is being cut. */
const underWay = new Set<string>();
const listeners = new Set<() => void>();

/** Called whenever a picture is queued, done or failed. Returns the unsubscribe. */
export function subscribePictures(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether the picture of the pen edit `id` (a copy: of its original) is still being prepared. */
export function pictureUnderWay(id: string): boolean {
  return underWay.has(originalIdOf(id));
}

/** The picture the pen edit has now, or null. */
export async function currentPictureUri(id: string): Promise<string | null> {
  const {index} = await readPenEditIndex();
  const entry = index.entries.find(item => item.id === id);
  return entry?.hasPicture ? penEditPictureUri(storageId(entry)) : null;
}

/** Queues the pictures of texts just written on `page`. */
export function queuePictures(notePath: string, page: number, cuts: PictureCutPlace[]): void {
  queueCut(cuts.map(cut => cut.id), () => cutAndKeep(notePath, page, cuts));
}

/** Try again: the picture is cut from where the handwriting is on its page now. */
export function retryPicture(id: string): void {
  if (pictureUnderWay(id)) {
    return;
  }
  queueCut([originalIdOf(id)], async () => {
    const {index} = await readPenEditIndex();
    const entry = index.entries.find(item => item.id === id);
    const rect = entry ? await handwritingRect(entry) : null;
    if (!entry || !rect) {
      logWarn('HandwritingPicture', 'handwriting not on its page', {id});
      return;
    }
    await cutAndKeep(entry.notePath, entry.page, [{id: storageId(entry), rect}]);
  });
}

function queueCut(ids: string[], run: () => Promise<void>): void {
  ids.forEach(id => underWay.add(id));
  notify();
  queueHostWork('tag.picture', async () => {
    try {
      await run();
    } finally {
      ids.forEach(id => underWay.delete(id));
      notify();
    }
  });
}

function notify(): void {
  [...listeners].forEach(listener => listener());
}

async function handwritingRect(entry: PenEditEntry): Promise<Rect | null> {
  let elements: Element[] = [];
  try {
    elements = await readPageElements(entry.notePath, entry.page);
    return unionRects(
      resolvePenEdit(entry, elements)
        .strokes.map(elementRect)
        .filter((rect): rect is Rect => rect !== null),
    );
  } finally {
    await recycleElements(elements);
  }
}

async function cutAndKeep(notePath: string, page: number, cuts: PictureCutPlace[]): Promise<void> {
  const pagePng = await temporaryPicturePath(`page-${page}-${Date.now()}`);
  if (!pagePng) {
    logWarn('HandwritingPicture', 'no place for the page picture', {page});
    return;
  }
  const targets = await Promise.all(cuts.map(async cut => ({id: cut.id, rect: padded(cut.rect), target: await penEditPicturePath(cut.id)})));
  const result = await cutNotePictures(notePath, page, pagePng, targets);
  const done = new Set(targets.filter(cut => result.written.includes(cut.target)).map(cut => cut.id));
  if (done.size > 0) {
    await changePenEditIndex(current => ({
      ...current,
      entries: current.entries.map(entry => (done.has(storageId(entry)) ? {...entry, hasPicture: true} : entry)),
    }));
  }
  const summary = {page, cuts: cuts.length, written: done.size, error: result.error};
  if (result.error) {
    logWarn('HandwritingPicture', 'not every picture cut', summary);
  } else {
    logInfo('HandwritingPicture', 'cut', summary);
  }
}

function padded(rect: Rect): Rect {
  return {left: rect.left - PICTURE_MARGIN, top: rect.top - PICTURE_MARGIN, right: rect.right + PICTURE_MARGIN, bottom: rect.bottom + PICTURE_MARGIN};
}
