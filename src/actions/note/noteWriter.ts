import type {Element} from 'sn-plugin-lib';
import {createNoteBackupPayload} from '../../domain/backupPayload';
import {changedSinceRead, pageAfterInsert, pagesAfter, type ElementAt, type NewLink, type NoteEdit} from '../../domain/note/edit';
import {findAgain, type NotePage} from '../../domain/note/model';
import {linksOf} from '../../domain/note/scan';
import {parseBlockTag} from '../../domain/blockTag';
import {plural} from '../../domain/plural';
import {isNormalTextElement} from '../../domain/textboxEditPlan';
import type {StyledTextboxInsert} from '../../domain/textboxInsert';
import {ELEMENT_TYPE_GEO, ELEMENT_TYPE_LINK, ELEMENT_TYPE_STROKE, TEXT_TYPE_NORMAL} from '../../domain/textboxModel';
import {backupBeforeChange} from '../../storage/backupFile';
import {deletePageElements, modifyPageElements, readNotePageCount, readPageElements, saveNote} from '../../supernote/noteElements';
import {insertLinks} from '../../supernote/noteLinkElements';
import {appendNotePages, insertNotePages, insertTextboxesIntoFile, removeNotePages} from '../../supernote/noteTextInsertion';
import {recycleElements} from '../../supernote/sdkElements';
import {logInfo, logWarn} from '../../utils/log';
import {perfEvent, timed} from '../../utils/perf';
import {holdHostWork} from '../hostWork';
import {rememberWrittenPages} from '../manuscriptCache';
import {syncOwnElements} from '../ownElements';
import {penEditBackupData, penEditEntries} from '../penEditReview';
import {beginPageWrite} from '../pageWrites';
import {keepElements, readPages} from './noteReader';
import {changeStamp} from './noteStore';
import {pageWhen} from './pageWhen';

/**
 * The one way an edit gets into the note (technical-design-note-model.md §8), always in this order: save,
 * look up every textbox the edit is about, backup, add pages, add the new textboxes and see that
 * they are there; only then change and remove the old ones, put titles and links right, remove emptied
 * pages, and compare the pages with what they should hold. So a text is never gone from both its old
 * and its new place, whichever call NOTE refuses: until the new text is there, the old isn't touched,
 * and what was added is taken back.
 */

export type WriteResult = {
  backupPath: string | null;
  /** NOTE titles of others taken over. */
  takenOver: number;
  /** What to add to the action's message: titles or links that could not be set, pages to look at; "" for none. */
  note: string;
  /** Why the edit's new link isn't on its page, or null. */
  linkError: Error | null;
};

/** Marks an error after which part of the change is on the note: no text is missing, some may be there twice. */
const PARTLY = Symbol('partly written');

export function isPartlyWritten(error: unknown): boolean {
  return error instanceof Error && PARTLY in error;
}

/** Letters of NOTE's reason kept in a message (the status line shows short messages only). */
const REASON_CHARS = 80;

function partlyWritten(error: unknown): Error {
  const reason = (error instanceof Error ? error.message : 'NOTE refused a step.').slice(0, REASON_CHARS);
  return Object.assign(new Error(`${reason} The change is only partly on the note: no text is lost, but some may be there twice.`), {
    [PARTLY]: true,
  });
}

/**
 * NOTE took a new text but doesn't show it, even after waiting. It may still turn up, so the change isn't
 * offered again: that could put the text there twice.
 */
function notShown(page: number): Error {
  return Object.assign(new Error(`The new text isn't on page ${page + 1} yet. Look there before you apply it again, or it may be there twice.`), {
    [PARTLY]: true,
  });
}

let last: Promise<unknown> = Promise.resolve();

/**
 * Runs one change of a note after the one before it, with the plugin's other work on the page waiting
 * (page reads of the Review, recognition, later tagging).
 */
export function inTurn<T>(label: string, work: () => Promise<T>): Promise<T> {
  const run = async () => {
    const endWrite = beginPageWrite(label);
    const release = holdHostWork();
    try {
      return await work();
    } finally {
      release();
      endWrite();
    }
  };
  const turn = last.then(run, run);
  last = turn.catch(() => undefined);
  return turn;
}

/** A page as read for writing: NOTE's own elements, and the same as plain values. */
type OpenPage = {elements: Element[]; plain: NotePage};

export function writeEdit(notePath: string, edit: NoteEdit, onProgress: (message: string) => void = () => undefined): Promise<WriteResult> {
  return inTurn('edit', () => new EditWriter(notePath, edit, onProgress).write());
}

class EditWriter {
  /** The pages read for writing, by their number before the change. */
  private readonly open = new Map<number, OpenPage>();
  /** The pages the edit adds to, as they were before (numbers after the pages were added). */
  private readonly before = new Map<number, NotePage>();
  /** What the pages should hold afterwards, without titles and links (numbers after the pages were added). */
  private wanted: Map<number, NotePage> = new Map();
  private pageCount = 0;
  /** Something was added that can still be taken back. */
  private added = false;
  /** The old text is no longer all as it was: from here on nothing is taken back. */
  private changed = false;
  /** A page of before the edit that took new text and doesn't show it. */
  private notShownOn: number | null = null;
  /** Pages left without text and removed. */
  private gone: number[] = [];

  constructor(
    private readonly notePath: string,
    private readonly edit: NoteEdit,
    private readonly onProgress: (message: string) => void,
  ) {}

  async write(): Promise<WriteResult> {
    const {edit} = this;
    this.onProgress('Saving the note…');
    await timed('write.save', () => saveNote(edit.reason));
    try {
      await timed('write.check', () => this.check());
      const backupPath = await this.backup();
      await timed('write.add', () => this.addAll(), {pages: edit.add.size, newPages: edit.insert.count + edit.append});
      await timed('write.change', () => this.changeAll(), {changed: edit.update.length, removed: edit.remove.length});
      const {note, linkError} = await timed('write.own', () => this.ownElements());
      // Everything is written by now: a page that can't be read again is no failure of the change.
      const differing = await timed('write.confirm', () => this.confirm()).catch(error => {
        logWarn('NoteWriter', 'result not compared', error);
        return [];
      });
      logInfo('NoteWriter', 'written', {reason: edit.reason, changed: edit.update.length, removed: edit.remove.length, differing: differing.length});
      return {backupPath, takenOver: edit.backup.titles.length, note: `${note}${differingNote(differing)}`, linkError};
    } catch (error) {
      const partly = this.changed || !(await this.takeBack());
      const unsure = this.changed ? null : this.notShownOn;
      logWarn('NoteWriter', 'edit failed', {reason: edit.reason, partly, unsure: unsure !== null}, error);
      if (unsure !== null) {
        throw notShown(unsure);
      }
      throw partly ? partlyWritten(error) : error;
    } finally {
      await this.close([...this.open.keys()]);
    }
  }

  /** Reads the pages the edit is about and looks its textboxes up. Nothing has been changed so far. */
  private async check(): Promise<void> {
    const {edit, notePath} = this;
    this.pageCount = await readNotePageCount(notePath);
    const pages = [...new Set([...edit.backup.pages, ...edit.update.map(item => item.page), ...edit.remove.map(item => item.page)])];
    this.onProgress('Reading the pages again…');
    for (const page of pages.sort((a, b) => a - b)) {
      const {plain} = await this.openPage(page, page);
      this.lookUp(page, page, plain);
    }
    // The pages that get text without being changed otherwise.
    const old = Array.from({length: this.pageCount}, (_, page) => page).filter(page => edit.add.has(pageAfterInsert(edit.insert, page)));
    for (const [page, elements] of await readPages(notePath, old)) {
      this.before.set(pageAfterInsert(edit.insert, page), elements);
    }
    const touched = new Map([...this.open].map(([page, {plain}]) => [page, plain]));
    this.wanted = pagesAfter(touched, edit);
    // Pages that only get text were not planned on: what they hold plus the new text.
    for (const [page, elements] of this.before) {
      if (![...touched.keys()].some(before => pageAfterInsert(edit.insert, before) === page)) {
        this.wanted.set(page, [...elements, ...(this.wanted.get(page) ?? [])]);
      }
    }
  }

  /** Reads a page with NOTE's own elements. `at`: the number it has now. */
  private async openPage(page: number, at: number): Promise<OpenPage> {
    await this.close([page]);
    const stamp = changeStamp(this.notePath, at);
    const elements = await readPageElements(this.notePath, at);
    const opened = {elements, plain: keepElements(this.notePath, at, elements, stamp)};
    this.open.set(page, opened);
    return opened;
  }

  private async close(pages: number[]): Promise<void> {
    for (const page of pages) {
      const opened = this.open.get(page);
      this.open.delete(page);
      await recycleElements(opened?.elements ?? []);
    }
  }

  /** The numbers the edit's elements of `page` have now, as the plan's number → the page's. */
  private lookUp(page: number, at: number, plain: NotePage): Map<number, number> {
    const found = new Map<number, number>();
    const taken = new Set<number>();
    const wanted: ElementAt[] = [...this.edit.update, ...this.edit.remove].filter(item => item.page === page);
    for (const {element} of wanted) {
      const now = findAgain(plain, element, taken) ?? sameText(plain, element, taken);
      if (!now) {
        throw changedSinceRead(at, element.textBox ? undefined : 'Handwriting');
      }
      taken.add(now.numInPage);
      found.set(element.numInPage, now.numInPage);
    }
    return found;
  }

  private async backup(): Promise<string | null> {
    const {pages, titles, marks} = this.edit.backup;
    if (pages.length === 0) {
      return null;
    }
    const {backupPath} = await backupBeforeChange(
      async () => {
        const entries = await penEditEntries(marks?.penEditIds ?? []);
        return createNoteBackupPayload(
          this.notePath,
          pages.map(page => ({page, textboxes: (this.open.get(page)?.elements ?? []).filter(isNormalTextElement)})),
          {titles, marks, ...(entries.length > 0 ? {penEdits: await penEditBackupData(entries)} : {})},
        );
      },
      () => this.onProgress('Writing the backup…'),
    );
    return backupPath;
  }

  /** Adds pages and the new textboxes, and sees that they are there. */
  private async addAll(): Promise<void> {
    const {edit, notePath, pageCount} = this;
    const {insert, append} = edit;
    this.added = insert.count + append + edit.add.size > 0;
    if (insert.count + append > 0) {
      this.onProgress(`Adding ${plural(insert.count + append, 'page')}…`);
      await insertNotePages(notePath, insert.at, insert.count);
      await appendNotePages(notePath, pageCount + insert.count, append);
      if ((await readNotePageCount(notePath)) !== pageCount + insert.count + append) {
        throw new Error('NOTE did not add the page.');
      }
    }
    for (const [page, inserts] of [...edit.add].sort(([a], [b]) => a - b)) {
      this.onProgress(`Writing page ${page + 1}…`);
      if (!(await this.addTextboxes(page, inserts))) {
        throw new Error('NOTE did not keep the new text.');
      }
    }
    this.rememberNewPages();
  }

  /**
   * Puts the new textboxes on a page with one call, and one by one when NOTE doesn't take them
   * together. False when the page doesn't show them afterwards.
   */
  private async addTextboxes(page: number, inserts: StyledTextboxInsert[]): Promise<boolean> {
    const {notePath} = this;
    const before = this.before.get(page) ?? [];
    const holds = (now: NotePage) => holdsNew(before, now, inserts);
    if (inserts.length > 1) {
      const refused = await insertTextboxesIntoFile(notePath, page, inserts).then(
        () => null,
        error => String(error),
      );
      const {elements, shown} = await pageWhen(notePath, page, holds);
      if (shown) {
        return true;
      }
      const some = addedNumbers(before, elements, inserts);
      if (!refused && some.length === 0) {
        return this.newTextMissing(page);
      }
      logWarn('NoteWriter', 'textboxes go in one by one', {page, count: inserts.length, refused});
      await deletePageElements(notePath, page, some);
    }
    for (const insert of inserts) {
      await insertTextboxesIntoFile(notePath, page, [insert]);
    }
    return (await pageWhen(notePath, page, holds)).shown || this.newTextMissing(page);
  }

  /** The page took new text without a word against it and doesn't show it. A new page goes again, and the text with it. */
  private newTextMissing(page: number): false {
    const {insert} = this.edit;
    if (page < this.pageCount + insert.count && (page < insert.at || page >= insert.at + insert.count)) {
      this.notShownOn = page;
    }
    return false;
  }

  /** Removes the textboxes and pages added so far, so the note is as before. False when some may be left. */
  private async takeBack(): Promise<boolean> {
    if (!this.added) {
      return true;
    }
    const {edit, notePath, pageCount} = this;
    const {insert} = edit;
    try {
      const added = (await readNotePageCount(notePath)) - pageCount;
      const inserted = Math.min(added, insert.count);
      // Texts come after all the pages: with a page missing none was written yet.
      const written = inserted === insert.count ? [...edit.add].filter(([page]) => page < pageCount + added) : [];
      for (const [page, inserts] of written) {
        const [now = []] = (await readPages(notePath, [page])).values();
        const numbers = addedNumbers(this.before.get(page) ?? [], now, inserts);
        await deletePageElements(notePath, page, numbers);
        if (page === this.notShownOn && numbers.length >= inserts.length) {
          this.notShownOn = null;
        }
      }
      const newPages = [
        ...Array.from({length: inserted}, (_, index) => insert.at + index),
        ...Array.from({length: added - inserted}, (_, index) => pageCount + inserted + index),
      ];
      const read = await readPages(notePath, newPages);
      const empty = newPages.filter(page => read.get(page)?.length === 0);
      await removeNotePages(notePath, empty);
      return empty.length === newPages.length && (await this.asBefore(written.map(([page]) => page)));
    } catch (error) {
      logWarn('NoteWriter', 'added text not taken back', error);
      return false;
    }
  }

  /** Whether the pages that got text hold as many textboxes as before (`pages`: numbers with the added pages). */
  private async asBefore(pages: number[]): Promise<boolean> {
    const {at, count} = this.edit.insert;
    for (const page of pages) {
      const before = this.before.get(page);
      const now = page >= at + count ? page - count : page;
      if (before && !(await pageWhen(this.notePath, now, elements => textsOf(elements).length === textsOf(before).length)).shown) {
        return false;
      }
    }
    return true;
  }

  /** New pages hold only what was written here: shown as done in the Review, checked first (technical-design-review-speed.md §5). */
  private rememberNewPages(): void {
    const {insert, append} = this.edit;
    if (insert.count + append > 0) {
      const count = this.pageCount + insert.count;
      rememberWrittenPages(this.notePath, count + append, [
        ...Array.from({length: insert.count}, (_, index) => insert.at + index),
        ...Array.from({length: append}, (_, index) => count + index),
      ]);
    }
  }

  /** Changes and removes the old textboxes; the new ones are on the note by now. */
  private async changeAll(): Promise<void> {
    const {edit, notePath} = this;
    const pages = [...new Set([...edit.update, ...edit.remove].map(item => item.page))].sort((a, b) => a - b);
    for (const page of pages) {
      const at = pageAfterInsert(edit.insert, page);
      this.onProgress(`Changing page ${at + 1}…`);
      // New textboxes on the page gave the old ones other numbers.
      const {elements, plain} = edit.add.has(at) ? await this.openPage(page, at) : (this.open.get(page) as OpenPage);
      const numbers = this.lookUp(page, at, plain);
      const byNumber = new Map(elements.map(element => [element.numInPage, element]));
      const updates = edit.update
        .filter(item => item.page === page)
        .map(({element, to}) => {
          const now = byNumber.get(numbers.get(element.numInPage) as number) as Element;
          return {...now, userData: to.userData ?? now.userData, textBox: {...now.textBox, ...to.textBox}} as Element;
        });
      const remove = edit.remove.filter(item => item.page === page).map(({element}) => numbers.get(element.numInPage) as number);
      if (updates.length > 0) {
        await modifyPageElements(notePath, at, updates);
        this.changed = true;
        // A text that goes may stand in a changed one now (a join): see that it does before it goes.
        if (edit.remove.some(item => item.page === page && isNormalTextElement(item.element))) {
          const wanted = textsOf(updates as unknown as NotePage);
          if (!(await pageWhen(notePath, at, now => missing(wanted, textsOf(now)).length === 0)).shown) {
            throw new Error('NOTE did not keep the new text.');
          }
        }
      }
      if (remove.length > 0) {
        this.changed = true;
        await deletePageElements(notePath, at, remove);
      }
      // The titles go by what the page shows.
      await this.showsWanted(at, at);
    }
    await this.removeEmptied();
  }

  /** Removes the pages left without text. A page that still holds some stays. */
  private async removeEmptied(): Promise<void> {
    const {edit, notePath} = this;
    if (edit.emptied.length === 0) {
      return;
    }
    for (const page of edit.emptied) {
      if ((await pageWhen(notePath, page, elements => !elements.some(isNormalTextElement))).shown) {
        this.gone.push(page);
      }
    }
    this.gone.sort((a, b) => a - b);
    if (this.gone.length > 0) {
      this.onProgress(`Removing ${plural(this.gone.length, 'empty page')}…`);
      await removeNotePages(notePath, this.gone);
    }
  }

  /** Whether a page, now at `at`, comes to show the texts it should and not the marks that went. */
  private async showsWanted(page: number, at: number): Promise<boolean> {
    const wanted = this.wanted.get(page) ?? [];
    const texts = textsOf(wanted).sort().join('\n');
    const {shown} = await pageWhen(this.notePath, at, now => textsOf(now).sort().join('\n') === texts && inkOf(now) <= inkOf(wanted));
    return shown;
  }

  /** Titles and links; a failure here is a sentence for the message, the text is right by then. */
  private async ownElements(): Promise<{note: string; linkError: Error | null}> {
    const {own} = this.edit;
    if (!own) {
      return {note: '', linkError: null};
    }
    this.onProgress('Setting the titles…');
    const linkError = own.link ? await addLink(this.notePath, own.link) : null;
    const {failed} = await syncOwnElements(this.notePath, own.pages);
    return {note: failed, linkError};
  }

  /** The pages (0-based, as they are now) that don't hold exactly the texts they should, or still marks that went. */
  private async confirm(): Promise<number[]> {
    const {gone, wanted} = this;
    const differing: number[] = [];
    for (const page of wanted.keys()) {
      if (gone.includes(page)) {
        continue;
      }
      const at = page - gone.filter(removed => removed < page).length;
      if (!(await this.showsWanted(page, at))) {
        differing.push(at);
      }
    }
    if (differing.length > 0) {
      perfEvent('write.differs', {pages: differing.length});
    }
    return differing;
  }
}

/** A page's texts without whitespace, which NOTE may keep differently. */
const textsOf = (page: NotePage): string[] =>
  page.filter(isNormalTextElement).map(element => (element.textBox.textContentFull ?? '').replace(/\s+/g, ''));

/** How much handwriting a page has. */
const inkOf = (page: NotePage): number => page.filter(element => element.type === ELEMENT_TYPE_STROKE || element.type === ELEMENT_TYPE_GEO).length;

function differingNote(pages: number[]): string {
  return pages.length === 0
    ? ''
    : ` Not every change is on ${pages.length === 1 ? 'page' : 'pages'} ${pages.map(page => page + 1).join(', ')}: look there before you go on.`;
}

/** The textbox under its old number with its old text and tag, when only its place or style reads differently now. */
function sameText(page: NotePage, wanted: ElementAt['element'], taken: ReadonlySet<number>): ElementAt['element'] | undefined {
  return page.find(
    item =>
      isNormalTextElement(item) &&
      !taken.has(item.numInPage) &&
      item.numInPage === wanted.numInPage &&
      item.userData === wanted.userData &&
      item.textBox.textContentFull === wanted.textBox?.textContentFull,
  );
}

/** Whether the page got the new textboxes: as many more, or each of the texts once more than before. */
function holdsNew(before: NotePage, now: NotePage, inserts: StyledTextboxInsert[]): boolean {
  const boxes = (page: NotePage) => page.filter(element => element.type === TEXT_TYPE_NORMAL).length;
  if (boxes(now) >= boxes(before) + inserts.length) {
    return true;
  }
  return missing([...textsOf(before), ...inserts.map(insert => insert.text.replace(/\s+/g, ''))], textsOf(now)).length === 0;
}

/** The texts of `wanted` that `texts` doesn't hold as often. */
function missing(wanted: string[], texts: string[]): string[] {
  const left = [...texts];
  return wanted.filter(text => {
    const index = left.indexOf(text);
    left.splice(index, index < 0 ? 0 : 1);
    return index < 0;
  });
}


/** The numbers of the elements that weren't on the page before and carry a text of `inserts`. */
function addedNumbers(before: NotePage, now: NotePage, inserts: StyledTextboxInsert[]): number[] {
  const old = new Set<number>();
  before.forEach(element => {
    const same = findAgain(now, element, old);
    if (same) {
      old.add(same.numInPage);
    }
  });
  const texts = new Set(inserts.map(insert => insert.text));
  return now
    .filter(element => !old.has(element.numInPage) && texts.has(element.textBox?.textContentFull ?? ''))
    .map(element => element.numInPage);
}

/**
 * Puts a link of ours on its page and reads the page again: NOTE's answer alone doesn't say that the
 * link is there with its tag, and without it nothing connects the page to the section.
 */
async function addLink(notePath: string, {page, ...link}: NewLink): Promise<Error | null> {
  try {
    await insertLinks(notePath, page, [link]);
    await saveNote('linking the thinking page');
    const [elements = []] = (await readPages(notePath, [page])).values();
    const to = parseBlockTag(link.userData)?.to;
    if (linksOf(page, elements).some(item => item.to === to)) {
      return null;
    }
    const untagged = elements.some(element => element.type === ELEMENT_TYPE_LINK && !element.userData);
    return new Error(untagged ? 'NOTE kept the link without the tag that names its section.' : 'NOTE did not keep the link.');
  } catch (error) {
    logWarn('NoteWriter', 'link not written', error);
    return error instanceof Error ? error : new Error('NOTE gave no reason.');
  }
}
