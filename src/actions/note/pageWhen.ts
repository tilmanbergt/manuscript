import type {NotePage} from '../../domain/note/model';
import {saveNote} from '../../supernote/noteElements';
import {logWarn} from '../../utils/log';
import {pause} from '../../utils/pause';
import {perfEvent} from '../../utils/perf';
import {readPages} from './noteReader';
import {doubtPage, isLate} from './noteStore';

/**
 * Reads a page just written until it shows the change. For the page that is open in NOTE, `getElements` can
 * answer for a moment with the page as it was before the write, or between two writes; taking that as the result would
 * report a change as refused that is on the note, and a second try would put its text there twice.
 */

/** Pauses before each further reading; when they don't help, once more after a save. */
const WAITS_MS = [150, 300, 600, 1000, 1500];
const WAITS_AFTER_SAVE_MS = [500, 1000, 2000];

/** `shown`: the page shows the change. If not, what was read isn't held as the page. */
export async function pageWhen(notePath: string, page: number, holds: (elements: NotePage) => boolean): Promise<{elements: NotePage; shown: boolean}> {
  const started = Date.now();
  let readings = 0;
  let saved = false;
  const done = (elements: NotePage, shown: boolean) => {
    if (readings > 1) {
      perfEvent('write.waited', {page, ms: Date.now() - started, readings, saved, shown});
    }
    return {elements, shown};
  };
  const read = async () => {
    readings += 1;
    return (await readPages(notePath, [page])).get(page) ?? [];
  };

  const lateBefore = isLate(notePath, page);
  let elements = await read();
  // The reader has waited already when it still got the page from before the write.
  if (!lateBefore && !isLate(notePath, page)) {
    for (const ms of WAITS_MS) {
      if (holds(elements)) {
        return done(elements, true);
      }
      await pause(ms);
      doubtPage(notePath, page);
      elements = await read();
    }
    if (holds(elements)) {
      return done(elements, true);
    }
  }
  saved = await saveNote('reading the page again').then(
    () => true,
    error => {
      logWarn('NoteWriter', 'not saved while waiting for the page', error);
      return false;
    },
  );
  for (const ms of [0, ...WAITS_AFTER_SAVE_MS]) {
    await pause(ms);
    doubtPage(notePath, page);
    elements = await read();
    if (holds(elements)) {
      return done(elements, true);
    }
  }
  doubtPage(notePath, page);
  return done(elements, false);
}
