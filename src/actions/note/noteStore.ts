import {samePage, type NotePage} from '../../domain/note/model';
import {onNoteWrite, type NoteWrite} from '../../supernote/noteWrites';
import {perfEvent} from '../../utils/perf';

/**
 * The notes in memory (technical-design-note-model.md §5): each page's elements as last read. A page
 * counts as checked from its reading until something changes it. While the card is open only the
 * plugin itself can change the note, and every change it makes says which page it touched
 * (`supernote/noteWrites.ts`); so a checked page is never read again. With the card closed nothing
 * counts as checked: the user writes on the pages then.
 *
 * Only `noteReader.ts` puts pages in here.
 */

/**
 * `checked`: as the note holds it now. `before`: read before the card opened (the user may have
 * written there since). `changed`: the plugin has written there since, so this is no longer true.
 * `late`: the same, and a reading after it didn't show the change yet.
 */
type HeldPage = {elements: NotePage; state: 'checked' | 'before' | 'changed' | 'late'};

type HeldNote = {
  /** The index is the page number; null: never read. */
  pages: Array<HeldPage | null>;
  /** Whether `pages` is as long as the note; before that, single pages may have been read. */
  counted: boolean;
  /** Changes so far, of single pages and of the pages' order: a reading overtaken by one doesn't count. */
  writes: number[];
  moves: number;
  /** Pages changed in the open note since the last save: the file holds the change only after it. */
  unsaved: Set<number | null>;
  /** Per page: where the changes stood when the Review read its marks. */
  reviewed: Map<number, string>;
};

const notes = new Map<string, HeldNote>();

/** How many cards are open (the old one closes after the new one opened when the plugin is reopened). */
let sessions = 0;

function noteOf(notePath: string): HeldNote {
  let note = notes.get(notePath);
  if (!note) {
    note = {pages: [], counted: false, writes: [], moves: 0, unsaved: new Set(), reviewed: new Map()};
    notes.set(notePath, note);
  }
  return note;
}

function forgetChecks(): void {
  for (const note of notes.values()) {
    note.moves += 1;
    note.pages.forEach(page => {
      if (page?.state === 'checked') {
        page.state = 'before';
      }
    });
  }
}

/**
 * The card opened: every page is read once more before it counts, and then holds until the card
 * closes. Returns the end of it.
 */
export function openNoteSession(): () => void {
  forgetChecks();
  sessions += 1;
  let open = true;
  return () => {
    if (open) {
      open = false;
      sessions -= 1;
      forgetChecks();
    }
  };
}

function touch(note: HeldNote, page: number): void {
  note.writes[page] = (note.writes[page] ?? 0) + 1;
  const held = note.pages[page];
  if (held) {
    held.state = 'changed';
  }
}

function touchOpen(page: number | null): void {
  // The call names no note: it is the open one, and of any other nothing is shown.
  for (const note of notes.values()) {
    if (page === null) {
      note.pages.forEach((_held, index) => touch(note, index));
    } else {
      touch(note, page);
    }
  }
}

function follow(write: NoteWrite): void {
  switch (write.kind) {
    case 'page':
      touch(noteOf(write.notePath), write.page);
      return;
    case 'pageAdded':
    case 'pageRemoved': {
      const note = noteOf(write.notePath);
      note.moves += 1;
      if (write.page <= note.pages.length) {
        note.pages.splice(write.page, write.kind === 'pageAdded' ? 0 : 1, ...(write.kind === 'pageAdded' ? [null] : []));
      }
      return;
    }
    case 'unknown': {
      const note = noteOf(write.notePath);
      note.moves += 1;
      note.pages = [];
      note.counted = false;
      return;
    }
    case 'openNote':
      touchOpen(write.page);
      notes.forEach(note => note.unsaved.add(write.page));
      return;
    case 'saved':
      for (const note of notes.values()) {
        const unsaved = [...note.unsaved];
        note.unsaved.clear();
        unsaved.forEach(page => (page === null ? note.pages.forEach((_held, index) => touch(note, index)) : touch(note, page)));
      }
  }
}

onNoteWrite(follow);

/** The note has this many pages. Another count than known: pages moved in NOTE, so none is where it was. */
export function setPageCount(notePath: string, count: number): void {
  const note = noteOf(notePath);
  if (note.counted && note.pages.length !== count) {
    note.moves += 1;
    perfEvent('note.pagesMoved', {from: note.pages.length, to: count});
    note.pages = [];
  }
  note.counted = true;
  note.pages = Array.from({length: count}, (_, page) => note.pages[page] ?? null);
}

/** Whether a reading after a write still is the page from before it. */
export function readsAsBefore(notePath: string, page: number, elements: NotePage): boolean {
  const held = notes.get(notePath)?.pages[page];
  return held?.state === 'changed' && samePage(held.elements, elements);
}

/** What was read of the page doesn't show the last write yet: it doesn't count, and the page is read again. */
export function doubtPage(notePath: string, page: number): void {
  const note = noteOf(notePath);
  touch(note, page);
  const held = note.pages[page];
  if (held) {
    held.state = 'late';
  }
}

/** Whether the last reading of the page didn't show the last write. */
export const isLate = (notePath: string, page: number): boolean => notes.get(notePath)?.pages[page]?.state === 'late';

/** The page as the note holds it now, or null when it has to be read. */
export function checkedPage(notePath: string, page: number): NotePage | null {
  const held = notes.get(notePath)?.pages[page];
  return sessions > 0 && held?.state === 'checked' ? held.elements : null;
}

/** The whole note as last read, checked or not; null unless every page was read once. */
export function heldNote(notePath: string, pageCount: number): NotePage[] | null {
  const note = notes.get(notePath);
  const pages = note?.counted ? note.pages : [];
  const elements = pages.flatMap(page => (page ? [page.elements] : []));
  return pageCount > 0 && pages.length === pageCount && elements.length === pageCount ? elements : null;
}

/** What is held of the note, by page, and whether that is all of it. */
export function knownPages(notePath: string): {pages: Map<number, NotePage>; whole: boolean} {
  const note = notes.get(notePath);
  const pages = new Map((note?.pages ?? []).flatMap((page, index) => (page ? [[index, page.elements] as const] : [])));
  return {pages, whole: !!note?.counted && pages.size > 0 && pages.size === note.pages.length};
}

/** The pages to read before what is held says what the note holds: written on since they were read; `all`: never read, too. */
export function pagesToRead(notePath: string, all: boolean): number[] {
  return (notes.get(notePath)?.pages ?? []).flatMap((page, index) => (page?.state === 'changed' || page?.state === 'late' || (all && page === null) ? [index] : []));
}

/** Changes with every change of the note, by the plugin or found from outside. */
export function noteStamp(notePath: string): string {
  const note = noteOf(notePath);
  return `${note.moves}:${note.writes.reduce((sum, count) => sum + (count ?? 0), 0)}`;
}

/** Where the changes stand for a page: taken before reading it, given with what was read. */
export function changeStamp(notePath: string, page: number): string {
  const note = noteOf(notePath);
  return `${note.moves}:${note.writes[page] ?? 0}`;
}

/** Keeps what was read of a page, unless the page changed while it was read (`stamp`). */
export function holdPage(notePath: string, page: number, elements: NotePage, stamp: string): void {
  if (changeStamp(notePath, page) !== stamp) {
    return;
  }
  const {pages} = noteOf(notePath);
  while (pages.length <= page) {
    pages.push(null);
  }
  pages[page] = {elements, state: 'checked'};
}

/** The Review read this page's marks; `stamp` as for `holdPage`. */
export function markReviewed(notePath: string, page: number, stamp: string): void {
  noteOf(notePath).reviewed.set(page, stamp);
}

/** Whether nothing changed on the page since the Review read it, so it needn't look again. */
export function reviewHolds(notePath: string, page: number): boolean {
  return sessions > 0 && notes.get(notePath)?.reviewed.get(page) === changeStamp(notePath, page);
}

/** For the timings file: what is held right now. */
export function noteStoreState(): {notes: number; pages: number; checked: number} {
  const pages = [...notes.values()].flatMap(note => note.pages);
  return {notes: notes.size, pages: pages.length, checked: pages.filter(page => page?.state === 'checked').length};
}

/** Tests only. */
export function clearNotesForTests(): void {
  notes.clear();
  sessions = 0;
}
