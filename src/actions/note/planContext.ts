import type {NotePages} from '../../domain/note/edit';
import type {NotePage} from '../../domain/note/model';
import type {PlanContext} from '../../domain/note/plans/pageCheck';
import {getSettings} from '../../storage/settingsFile';
import {readNotePageCount, readPageSizeForDiagnostics} from '../../supernote/noteElements';
import {measureTextboxHeight} from '../../supernote/textboxMetrics';
import {readNote, readPages} from './noteReader';
import {heldNote, setPageCount, writtenSince} from './noteStore';

/** What was planned, and the note it was planned on. */
export type Planned<T> = {context: PlanContext; plan: T};

/**
 * Plans a change on the note in memory. What was read before the card opened will do to find out
 * which pages the change is about (`pagesOf`); only those are read again, and if one holds something
 * else by now, the change is planned anew. So a change of one page doesn't wait for the whole note to be read.
 */
export async function planOnNote<T>(
  notePath: string,
  plan: (context: PlanContext) => Promise<T> | T,
  pagesOf: (planned: T) => number[],
): Promise<Planned<T>> {
  const frame = {
    pageSize: await pageSizeOf(notePath),
    settings: getSettings(),
    measureHeight: ((text, width, fontSize, fontPath, addEmpty = true) =>
      measureTextboxHeight(text, width, fontSize, fontPath, addEmpty)) as PlanContext['measureHeight'],
  };
  let {pages, asRead} = await knownNote(notePath);
  for (;;) {
    const context: PlanContext = {...frame, pages};
    let planned: T;
    try {
      planned = await plan(context);
    } catch (error) {
      if (asRead) {
        throw error;
      }
      // A page not read since may be why: once more with all of them read.
      pages = byNumber(await readNote(notePath));
      asRead = true;
      continue;
    }
    const known = pages;
    const now = await readPages(notePath, [...new Set(pagesOf(planned))].filter(page => known.has(page)));
    if ([...now].every(([page, elements]) => same(elements, known.get(page)))) {
      return {context, plan: planned};
    }
    pages = new Map([...known, ...now]);
  }
}

const byNumber = (pages: NotePage[]): Map<number, NotePage> => new Map(pages.entries());

const same = (a: NotePage, b: NotePage | undefined): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** The note as last read, without what the plugin has overwritten since; read whole when a page is missing (`asRead`). */
async function knownNote(notePath: string): Promise<{pages: NotePages; asRead: boolean}> {
  const count = await readNotePageCount(notePath);
  setPageCount(notePath, count);
  const held = heldNote(notePath, count);
  if (!held) {
    return {pages: byNumber(await readNote(notePath)), asRead: true};
  }
  return {pages: new Map([...byNumber(held), ...(await readPages(notePath, writtenSince(notePath)))]), asRead: false};
}

async function pageSizeOf(notePath: string): Promise<PlanContext['pageSize']> {
  const size = await readPageSizeForDiagnostics(notePath, 0);
  return typeof size === 'string' ? null : size;
}

/** Refuses a change planned on a note that has another number of pages by now. */
export function checkPageCount({pages}: PlanContext, pageCount: number): void {
  if (pages.size !== pageCount) {
    throw new Error('Pages were added or removed since the note was read. Close Manuscript and open it again.');
  }
}
