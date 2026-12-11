/**
 * Text in brackets at the pen-up (technical-design-bracket-text.md §5, §6): after each pen stroke's
 * points are read, the newest strokes of the page in the pen-up record are checked; when the
 * stroke finishes brackets with their sign (`+` or a circle right after them, or the brackets
 * right after the sign), the page is read and the bracket texts with a sign are written at once:
 * the pin or the number appears while the user waits, and the text is recognised in the
 * background. Brackets alone wait for their sign, or for the Review. Runs on the host queue, so it
 * waits while a tag runs.
 */
import {finishesBracketSign} from '../domain/bracketFind';
import type {MarkStroke} from '../domain/marks/markStroke';
import type {PageSize} from '../domain/penEditModel';
import {markStrokeOf, type RecordEntry} from '../domain/penUpRecord';
import {getSettings} from '../storage/settingsFile';
import {readPageContext, readPageSizeForDiagnostics} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {settleBrackets} from './bracketSettle';
import {startTiming} from '../utils/perf';

/** The newest strokes looked at: two brackets and a `+` before or after them. */
const NEWEST = 4;

const sizes = new Map<string, PageSize>();
const counts = {checked: 0, finished: 0, written: 0, failed: 0};

export function bracketWatchSnapshot(): Record<string, number> {
  return {...counts};
}

async function pageSizeOf(notePath: string, page: number): Promise<PageSize | null> {
  const known = sizes.get(notePath);
  if (known) {
    return known;
  }
  const size = await readPageSizeForDiagnostics(notePath, page);
  if (typeof size === 'string') {
    return null;
  }
  sizes.set(notePath, size);
  return size;
}

/**
 * Called on the host queue after a stroke's points were read: `newestFirst` are the record's
 * entries of its note and page up to it, newest first.
 */
export async function watchBrackets(notePath: string, page: number, newestFirst: RecordEntry[]): Promise<void> {
  if (!getSettings().experimental.bracketText || !notePath || newestFirst.length < 3) {
    return;
  }
  const newest = newestFirst.slice(0, NEWEST);
  // Two brackets are tall; without one among the newest strokes there is nothing to check.
  if (!newest.some(entry => entry.kind === 'stroke' && entry.rect && entry.rect.bottom - entry.rect.top >= 40)) {
    return;
  }
  counts.checked += 1;
  const size = await pageSizeOf(notePath, page);
  if (!size) {
    return;
  }
  const strokes = newest
    .filter(entry => entry.kind === 'stroke')
    .map(entry => markStrokeOf(entry, size))
    .filter((stroke): stroke is MarkStroke => stroke !== null)
    .reverse();
  if (strokes.length < 3 || !finishesBracketSign(strokes)) {
    return;
  }
  counts.finished += 1;
  const end = startTiming('bracket.penUp', {page});
  const context = await readPageContext(notePath, page);
  try {
    const written = await settleBrackets(context, {signedOnly: true});
    counts.written += written ? 1 : 0;
    end({written});
  } catch (error) {
    counts.failed += 1;
    console.warn('[Bracket] not written at the pen-up', String(error));
    end({written: false});
  } finally {
    recycleElements(context.pageElements);
  }
}
