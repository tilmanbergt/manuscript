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
import {pageStrokeOf, type RecordEntry} from '../domain/penUpRecord';
import {analyzeBracket, isBracketSizedRect} from '../domain/marks/shapes/bracket';
import {getSettings} from '../storage/settingsFile';
import {readPageContext, readPageSizeForDiagnostics} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {lastSettleSummary, settleBrackets} from './bracketSettle';
import {startTiming} from '../utils/perf';

/** The newest strokes looked at: two brackets and a `+` before or after them. */
const NEWEST = 4;

const sizes = new Map<string, PageSize>();
const counts = {checked: 0, finished: 0, written: 0, failed: 0, noSize: 0};

/** The newest checks with a tall stroke, for Write Diagnostic Data: what was seen and what came of it. */
type WatchCheck = {
  at: string;
  page: number;
  strokes: Array<{num: number; rect: [number, number, number, number]; sized: boolean; bracket: string | null; points: number}>;
  finished: boolean;
  written?: boolean;
  ms?: number;
  error?: string;
};
const RECENT = 12;
const recent: WatchCheck[] = [];

function remember(check: WatchCheck): void {
  recent.push(check);
  if (recent.length > RECENT) {
    recent.splice(0, recent.length - RECENT);
  }
}

export function bracketWatchSnapshot(): Record<string, unknown> {
  return {...counts, recent: recent.map(check => ({...check})), lastSettle: lastSettleSummary()};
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
  const size = await pageSizeOf(notePath, page);
  if (!size) {
    counts.noSize += 1;
    return;
  }
  // Points and rects in page pixels: NOTE's rect in the event may be in pen coordinates.
  const strokes = newest
    .filter(entry => entry.kind === 'stroke')
    .map(entry => pageStrokeOf(entry, size))
    .filter((stroke): stroke is MarkStroke => stroke !== null)
    .reverse();
  // Two brackets are tall; without one among the newest strokes there is nothing to check.
  if (!strokes.some(stroke => isBracketSizedRect(stroke.rect))) {
    return;
  }
  counts.checked += 1;
  const finished = strokes.length >= 3 && finishesBracketSign(strokes);
  const check: WatchCheck = {
    at: new Date().toISOString(),
    page,
    strokes: strokes.map(stroke => ({
      num: stroke.numInPage,
      rect: [stroke.rect.left, stroke.rect.top, stroke.rect.right, stroke.rect.bottom].map(Math.round) as [number, number, number, number],
      sized: isBracketSizedRect(stroke.rect),
      bracket: isBracketSizedRect(stroke.rect) ? analyzeBracket(stroke.points)?.side ?? null : null,
      points: stroke.points?.length ?? 0,
    })),
    finished,
  };
  remember(check);
  if (!finished) {
    return;
  }
  counts.finished += 1;
  const start = Date.now();
  const end = startTiming('bracket.penUp', {page});
  const context = await readPageContext(notePath, page);
  try {
    const written = await settleBrackets(context, {signedOnly: true});
    counts.written += written ? 1 : 0;
    check.written = written;
    end({written});
  } catch (error) {
    counts.failed += 1;
    check.error = String(error);
    console.warn('[Bracket] not written at the pen-up', String(error));
    end({written: false});
  } finally {
    check.ms = Date.now() - start;
    recycleElements(context.pageElements);
  }
}
