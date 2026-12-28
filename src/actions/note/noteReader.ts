import type {Element} from 'sn-plugin-lib';
import {noteElement, type NotePage, type ReadElement} from '../../domain/note/model';
import {readNotePageCount, readPageElements} from '../../supernote/noteElements';
import {recycleElements} from '../../supernote/sdkElements';
import {pause} from '../../utils/pause';
import {perfEvent, timed} from '../../utils/perf';
import {changeStamp, checkedPage, doubtPage, holdPage, readsAsBefore, setPageCount} from './noteStore';

/**
 * The one way to read a note's text, titles and links (technical-design-note-model.md §6): from
 * memory where a page is checked, else from NOTE, one `getElements` per page. Whoever reads a page's
 * elements for something else (the Review its marks, the writer its numbers) hands them on through
 * `keepElements`, so no page is asked for twice.
 */

const plainPage = (elements: Element[]): NotePage => elements.map(element => noteElement(element as unknown as ReadElement));

/** Readings on their way, so two screens asking for the same page share one. */
const running = new Map<string, {stamp: string; page: Promise<NotePage>}>();

/**
 * For the page open in NOTE, `getElements` can answer for a moment with the page as it was before a write. A page
 * that reads as if nothing was written is read again after these pauses; if that doesn't help, it isn't held.
 */
const LATE_MS = [150, 300, 600, 1000];

/** Keeps a page's elements just read by someone else. `stamp`: from before that reading (`changeStamp`). */
export function keepElements(notePath: string, page: number, elements: Element[], stamp: string): NotePage {
  const plain = plainPage(elements);
  holdPage(notePath, page, plain, stamp);
  return plain;
}

async function readPage(notePath: string, page: number): Promise<NotePage> {
  const held = checkedPage(notePath, page);
  if (held) {
    return held;
  }
  const key = `${notePath}#${page}`;
  const stamp = changeStamp(notePath, page);
  const known = running.get(key);
  if (known?.stamp === stamp) {
    return known.page;
  }
  const reading = timed(
    'note.readPage',
    async () => {
      for (let tries = 0; ; tries++) {
        const elements = await readPageElements(notePath, page);
        try {
          const late = readsAsBefore(notePath, page, plainPage(elements));
          if (tries > 0 && (!late || tries === LATE_MS.length)) {
            perfEvent('note.readLate', {page, readings: tries + 1, shown: !late});
          }
          if (!late) {
            return keepElements(notePath, page, elements, stamp);
          }
          if (tries === LATE_MS.length) {
            doubtPage(notePath, page);
            return plainPage(elements);
          }
        } finally {
          await recycleElements(elements);
        }
        await pause(LATE_MS[tries]);
      }
    },
    {page},
  );
  const entry = {stamp, page: reading};
  running.set(key, entry);
  try {
    return await reading;
  } finally {
    if (running.get(key) === entry) {
      running.delete(key);
    }
  }
}

/** These pages as the note holds them, in this order. */
export async function readPages(notePath: string, pages: number[]): Promise<Map<number, NotePage>> {
  const read = new Map<number, NotePage>();
  for (const page of pages) {
    read.set(page, await readPage(notePath, page));
  }
  return read;
}

/** The whole note; the index is the page number. */
export async function readNote(notePath: string): Promise<NotePage[]> {
  const count = await readNotePageCount(notePath);
  setPageCount(notePath, count);
  return [...(await readPages(notePath, Array.from({length: count}, (_, page) => page))).values()];
}
