import type {PlanContext, ReviewPages} from '../../domain/note/plans/pageCheck';
import {getSettings} from '../../storage/settingsFile';
import {readPageSizeForDiagnostics} from '../../supernote/noteElements';
import {measureTextboxHeight} from '../../supernote/textboxMetrics';
import {readNote} from './noteReader';

const NO_REVIEW: ReviewPages = {pendingByPage: new Map(), unread: []};

/** What a planner works with: the whole note, its page size, the settings and how a text's height is measured. */
export async function planContext(notePath: string, review: ReviewPages = NO_REVIEW): Promise<PlanContext> {
  const pages = new Map((await readNote(notePath)).entries());
  const size = await readPageSizeForDiagnostics(notePath, 0);
  return {
    pages,
    pageSize: typeof size === 'string' ? null : size,
    settings: getSettings(),
    measureHeight: (text, width, fontSize, fontPath, addEmpty = true) => measureTextboxHeight(text, width, fontSize, fontPath, addEmpty),
    review,
  };
}

/** Refuses a change planned on a note that has another number of pages by now. */
export function checkPageCount({pages}: PlanContext, pageCount: number): void {
  if (pages.size !== pageCount) {
    throw new Error('Pages were added or removed since the note was read. Close Manuscript and open it again.');
  }
}
