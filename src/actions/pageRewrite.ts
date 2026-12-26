import type {Element, TextBox} from 'sn-plugin-lib';
import {createOutlineBackupPayload} from '../domain/backupPayload';
import {shiftedPage} from '../domain/outlineLayout';
import {covers, isOwnTitle, titleRect} from '../domain/noteTitlesPlan';
import {plural} from '../domain/plural';
import {isNormalTextElement} from '../domain/textboxEditPlan';
import type {StyledTextboxInsert} from '../domain/textboxInsert';
import type {PageElementData} from '../domain/textboxModel';
import {backupBeforeChange} from '../storage/backupFile';
import {deletePageElements, modifyPageElements, readNotePageCount, readPageElements, saveNote} from '../supernote/noteElements';
import {appendNotePages, insertNotePages, insertTextboxesIntoFile, removeNotePages} from '../supernote/noteTextInsertion';
import {recycleElements} from '../supernote/sdkElements';
import {rememberWrittenPages} from './manuscriptCache';
import {syncOwnElements} from './ownElements';
import {takeOverTitles, unwrittenMarked} from './titleSync';
import {logWarn} from '../utils/log';

/**
 * Rewriting pages of the note (technical-design-consolidation-package-3.md §3.1): the one sequence
 * behind the Outline plan and Clean up layout. Save, read the pages again, find every textbox the
 * plan read (refused if it changed), take over NOTE titles of others, write one backup, add pages,
 * change each page (in place, then removals), write the new textboxes, remove empty pages, put our
 * titles and links right. The plan only says what changes.
 */

export type TextElement = Element & {textBox: TextBox};

/** A textbox the rewrite changes, as the plan read it. */
export type RewriteBlock = {key: string; page: number; numInPage: number; text: string};

export type RewriteEdits = {
  /** By page as read: textboxes changed in place. */
  modify: Map<number, Element[]>;
  /** By page as read: numbers of the textboxes removed. */
  remove: Map<number, number[]>;
  /** By page after the rewrite: textboxes written new, in order. */
  inserts: Map<number, StyledTextboxInsert[]>;
};

export type PageRewrite = {
  /** Why the note is saved (for the log). */
  reason: string;
  /** Pages read, backed up and changed, numbered as the note is before the rewrite; none when it only adds pages. */
  pages: number[];
  blocks: RewriteBlock[];
  /** Pages added before `at` (the pages from `at` on move down). */
  insert?: {at: number; count: number};
  /** Pages added at the end, after the inserted ones. */
  append?: number;
  /** The edits, from the textboxes found again; `at` gives a page's number after the inserts. */
  edits: (found: Map<string, TextElement>, context: {now: Date; at: (page: number) => number}) => RewriteEdits;
  /**
   * Headings (block keys) whose text changes: our title over them goes, so the title sync writes one
   * over the new textbox and NOTE's table of contents doesn't keep the old words.
   */
  retitle?: string[];
  /** Pages removed at the end, numbered after the inserts and appends. */
  remove?: number[];
  /**
   * The pages whose titles are put right, given the note's page count afterwards, the pages that
   * got new textboxes and the page numbering after the inserts.
   */
  titles: (context: {pageCount: number; written: number[]; at: (page: number) => number}) => number[];
};

export type RewriteResult = {
  backupPath: string | null;
  /** NOTE titles of others taken over. */
  takenOver: number;
  /** What to add to the action's message: titles or links that could not be set; "" for none. */
  titlesNote: string;
};

export function changedSinceRead(page: number): Error {
  return new Error(`A textbox on page ${page + 1} changed since the outline was read. Read it again.`);
}

/** Each block's textbox on the pages read again, by number and text. */
export function findBlocksAgain(read: Map<number, Element[]>, blocks: RewriteBlock[]): Map<string, TextElement> {
  const found = new Map<string, TextElement>();
  for (const block of blocks) {
    const element = (read.get(block.page) ?? []).find(
      item =>
        isNormalTextElement(item) &&
        item.numInPage === block.numInPage &&
        (item.textBox.textContentFull ?? '').trim() === block.text,
    ) as TextElement | undefined;
    if (!element) {
      throw changedSinceRead(block.page);
    }
    found.set(block.key, element);
  }
  return found;
}

/** Our titles over these blocks' textboxes as read: element numbers by page. */
function titlesOver(
  read: Map<number, Element[]>,
  blocks: RewriteBlock[],
  found: Map<string, TextElement>,
): Map<number, number[]> {
  const over = new Map<number, number[]>();
  for (const [page, elements] of read) {
    const rects = blocks.filter(block => block.page === page).flatMap(block => found.get(block.key)?.textBox.textRect ?? []);
    const titles = elements.filter(element => {
      const title = isOwnTitle(element as unknown as PageElementData) && element.title ? titleRect(element.title) : null;
      return !!title && rects.some(rect => covers(title, rect));
    });
    over.set(page, titles.map(element => element.numInPage));
  }
  return over;
}

export async function rewritePages(
  notePath: string,
  pageCount: number,
  rewrite: PageRewrite,
  onProgress: (message: string) => void,
): Promise<RewriteResult> {
  onProgress('Saving the note…');
  await saveNote(rewrite.reason);

  const read = new Map<number, Element[]>();
  try {
    onProgress('Reading the pages again…');
    for (const page of rewrite.pages) {
      read.set(page, await readPageElements(notePath, page));
    }
    const found = findBlocksAgain(read, rewrite.blocks);
    const now = new Date();
    const shift = {insertAt: rewrite.insert?.at ?? pageCount, insertCount: rewrite.insert?.count ?? 0};
    const at = (page: number) => shiftedPage(shift, page);
    const edits = rewrite.edits(found, {now, at});

    const staleTitles = titlesOver(read, rewrite.blocks.filter(block => rewrite.retitle?.includes(block.key)), found);

    // NOTE titles of others become ours: the covered textboxes carry the mark from here on.
    const takeover = takeOverTitles(read, now);

    const {backupPath} =
      rewrite.pages.length === 0
        ? {backupPath: null}
        : await backupBeforeChange(
            () =>
              createOutlineBackupPayload(
                notePath,
                rewrite.pages.map(page => ({page, textboxes: (read.get(page) ?? []).filter(isNormalTextElement)})),
                takeover.backup,
              ),
            () => onProgress('Writing the backup…'),
          );

    if (shift.insertCount > 0) {
      onProgress(`Adding ${plural(shift.insertCount, 'page')}…`);
      await insertNotePages(notePath, shift.insertAt, shift.insertCount);
    }
    const count = pageCount + shift.insertCount;
    const append = rewrite.append ?? 0;
    if (append > 0) {
      onProgress(`Adding ${plural(append, 'page')}…`);
      await appendNotePages(notePath, count, append);
    }
    // The new pages get only textboxes written here: shown as done in the Review, checked first
    // (technical-design-review-speed.md §5).
    await rememberNewPages(notePath, [
      ...Array.from({length: shift.insertCount}, (_, n) => shift.insertAt + n),
      ...Array.from({length: append}, (_, n) => count + n),
    ]);

    // Per page: new places and styles first, then removals; new textboxes last (inserting may renumber).
    for (const page of rewrite.pages) {
      onProgress(`Changing page ${at(page) + 1}…`);
      const modify = edits.modify.get(page) ?? [];
      const remove = edits.remove.get(page) ?? [];
      const written = new Set([...modify.map(element => element.numInPage), ...remove]);
      await modifyPageElements(notePath, at(page), [...modify, ...unwrittenMarked(takeover, page, written)]);
      await deletePageElements(notePath, at(page), [...remove, ...(takeover.pages.get(page)?.titles ?? []), ...(staleTitles.get(page) ?? [])]);
    }
    for (const [page, items] of [...edits.inserts].sort((a, b) => a[0] - b[0])) {
      onProgress(`Writing page ${page + 1}…`);
      await insertTextboxesIntoFile(notePath, page, items);
    }
    const removed = rewrite.remove ?? [];
    if (removed.length > 0) {
      onProgress(`Removing ${plural(removed.length, 'empty page')}…`);
      await removeNotePages(notePath, removed);
    }

    // Titles over headings and linked files' names follow the text (technical-design-linked-files.md §4).
    onProgress('Setting the titles…');
    const {failed} = await syncOwnElements(
      notePath,
      rewrite.titles({pageCount: count + append - removed.length, written: [...edits.inserts.keys()], at}),
    );
    return {backupPath, takenOver: takeover.backup.length, titlesNote: failed};
  } finally {
    for (const elements of read.values()) {
      await recycleElements(elements);
    }
  }
}

/** Remembers the pages this rewrite added for the Review; a failure here only costs that. */
async function rememberNewPages(notePath: string, pages: number[]): Promise<void> {
  if (pages.length === 0) {
    return;
  }
  try {
    rememberWrittenPages(notePath, await readNotePageCount(notePath), pages);
  } catch (error) {
    logWarn('PageRewrite', 'new pages not remembered', error);
  }
}
