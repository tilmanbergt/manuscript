import type {Element} from 'sn-plugin-lib';
import type {PageParagraph} from '../domain/notes/noteRows';
import {badgeAnchor, storageId, tagId, updatePenEdit, type NoteInfo, type PenEditEntry, type StoredStroke} from '../domain/penEditModel';
import {isNoteKind, parsePenEditUserData} from '../domain/penEditTags';
import {checkOrder} from '../domain/manuscriptPages';
import {changePenEditIndex, readPenEditIndex, replacePenEditStrokes} from '../storage/penEditStore';
import {readStoredStroke} from '../supernote/lassoRead';
import {readNotePageCount, readPageElements} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {removeSidemarkTags} from '../supernote/penEditElements';
import {ensureBlockId} from './blockStatus';
import {erasePenEdits} from './editMarkerDrop';
import {pageParagraphs} from './notesRead';
import {resolvePenEdit} from './penEditReview';

/**
 * What the Review changes on a comment or an image (technical-design-comments-images.md §5.2):
 * every action writes at once, one entry update; no Apply is involved.
 */

/** Changes a note's info; an entry that is no note (any more) is left alone. */
async function changeNote(id: string, change: (note: NoteInfo) => NoteInfo): Promise<void> {
  await changePenEditIndex(current =>
    updatePenEdit(current, id, entry => (isNoteKind(entry.kind) ? {...entry, note: change(entry.note ?? {})} : entry)),
  );
}

/**
 * The paragraph the user chose (‹ ›, §2.2): stored as its block id; a textbox without one gets one
 * now, written into its `userData` - the only time a note writes onto the page.
 */
export async function chooseNoteParagraph(
  id: string,
  target: {page: number; numInPage: number; text: string; blockId: string | null},
): Promise<void> {
  const {index} = await readPenEditIndex();
  const entry = index.entries.find(item => item.id === id);
  if (!entry || !isNoteKind(entry.kind)) {
    throw new Error('This comment or image is no longer known.');
  }
  const blockId = target.blockId ?? (await ensureBlockId(entry.notePath, target));
  await changeNote(id, note => ({...note, paragraph: blockId}));
  console.log('[NoteEdit] paragraph', JSON.stringify({id, page: target.page, tagged: target.blockId === null}));
}

/** Done ✓ on a comment: checked off, or open again. It stays in the list, greyed. */
export async function setCommentDone(id: string, done: boolean): Promise<void> {
  await changeNote(id, note => {
    const next = {...note};
    delete next.done;
    return done ? {...next, done: true} : next;
  });
}

/** Place: an image goes before or after its paragraph (written to the file in a later version). */
export async function setImagePlace(id: string, place: 'before' | 'after'): Promise<void> {
  await changeNote(id, note => ({...note, place}));
}

async function noteEntry(id: string): Promise<PenEditEntry> {
  const {index} = await readPenEditIndex();
  const entry = index.entries.find(item => item.id === id);
  if (!entry || entry.state !== 'active' || !isNoteKind(entry.kind)) {
    throw new Error('This comment or image is no longer known.');
  }
  return entry;
}

/**
 * The page that holds an entry's badge now (technical-design-copies-and-insert-here.md §3): the
 * stored page first, then the others nearest first. Pages may have been inserted, deleted or moved
 * since the entry was last read. The page found is written back to the entry.
 */
export async function findBadgePage(entry: PenEditEntry): Promise<number> {
  const tag = tagId(entry);
  const pageCount = await readNotePageCount(entry.notePath);
  for (const page of checkOrder(entry.page, Array.from({length: pageCount}, (_, index) => index))) {
    let elements: Element[] = [];
    try {
      elements = await readPageElements(entry.notePath, page);
      const found = elements.some(element => {
        const badge = parsePenEditUserData(element.userData);
        return badge?.role === 'snippet' && badge.id === tag;
      });
      if (found) {
        if (page !== entry.page) {
          await changePenEditIndex(current => updatePenEdit(current, entry.id, item => ({...item, page})));
          console.log('[NoteEdit] badge found on another page', JSON.stringify({id: entry.id, from: entry.page, page}));
        }
        return page;
      }
    } finally {
      await recycleElements(elements);
    }
  }
  throw new Error('The sign of this comment or image is no longer in the note.');
}

/**
 * Drop (§5.4): the sign goes, the strokes lose their tag and are plain handwriting again, the
 * entry is dropped (housekeeping removes it later).
 */
export async function dropNote(id: string): Promise<void> {
  const entry = await noteEntry(id);
  const page = await findBadgePage(entry);
  const removed = await removeSidemarkTags(entry.notePath, page, tagId(entry), badgeAnchor(entry));
  if (!removed.done) {
    throw new Error(`Could not take the sign off the page (${removed.error ?? 'unknown error'}).`);
  }
  const doneAt = new Date().toISOString();
  await changePenEditIndex(current => updatePenEdit(current, id, item => ({...item, state: 'dropped', doneAt, dropReason: 'user'})));
}

/** Takes a comment with its handwriting off its page, because its text stands elsewhere now. */
export async function eraseNote(id: string): Promise<{backupPath: string | null}> {
  const entry = await noteEntry(id);
  return erasePenEdits(entry.notePath, await findBadgePage(entry), [id]);
}

/**
 * Update image: the image's tagged strokes as they are on the page now are stored in place of
 * those from tag time, and drawn as its picture (the picture from tag time goes).
 */
export async function updateNoteImage(id: string): Promise<void> {
  const found = await noteEntry(id);
  const entry = {...found, page: await findBadgePage(found)};
  let elements: Element[] = [];
  try {
    elements = await readPageElements(entry.notePath, entry.page);
    const {strokes} = resolvePenEdit(entry, elements);
    const read = (await Promise.all(strokes.map(readStoredStroke))).filter((stroke): stroke is StoredStroke => !!stroke && stroke.points.length >= 4);
    if (read.length === 0) {
      throw new Error('The image\'s handwriting is no longer on the page.');
    }
    // A copy's handwriting is stored once, with its original: the image changes on every occurrence.
    const stored = storageId(entry);
    await replacePenEditStrokes({version: 1, id: stored, pageSize: null, strokes: read});
    await changePenEditIndex(current => ({
      ...current,
      entries: current.entries.map(item => (storageId(item) === stored ? {...item, hasPicture: false} : item)),
    }));
    console.log('[NoteEdit] image updated', JSON.stringify({id, strokes: read.length}));
  } finally {
    await recycleElements(elements);
  }
}

/** The paragraphs of a page not read by the Review (‹ › past the page edge). */
export async function readPageParagraphs(notePath: string, page: number): Promise<PageParagraph[]> {
  let elements: Element[] = [];
  try {
    elements = await readPageElements(notePath, page);
    return pageParagraphs(page, elements).paragraphs;
  } finally {
    await recycleElements(elements);
  }
}
