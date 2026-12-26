/**
 * Finding a tag's mark (technical-design-pen-up-record.md §4): from the pen-up record when "Mark
 * from the record" is on and the record can vouch for the window, else by today's look-back
 * (technical-design-pen-edits.md §3.5), which also has the last word when the record finds no mark.
 */
import type {Element} from 'sn-plugin-lib';
import {readLookBack, readLookBackReplace, type TakenMarks} from '../domain/marks/pass1';
import type {Reading} from '../domain/marks/reading';
import type {MarkStroke} from '../domain/marks/markStroke';
import type {PageSize} from '../domain/penEditModel';
import {rectsMatch} from '../domain/penEditMatching';
import {LOOK_BACK_MAX_READS, LOOK_BACK_WINDOW, lookBackNumbers, withoutOwned} from '../domain/penEditPairing';
import {
  MAX_GAP_READS,
  recordNumberOf,
  recordWindow,
  trailStillThere,
  unexplainedNumbers,
  type RecordFallback,
} from '../domain/penUpRecord';
import type {Rect} from '../domain/textboxModel';
import {getSettings} from '../storage/settingsFile';
import {
  confirmMarkElements,
  noMarkCandidates,
  readElementNumbers,
  readLookBackWindow,
  withLookBackPoints,
} from '../supernote/penEditPageRead';
import {startTiming} from '../utils/perf';
import {penUpRecordOn, recordBelow} from './penUpRecord';
import {logWarn} from '../utils/log';

export type FoundMark = {
  window: MarkStroke[];
  reading: Reading | null;
  /** The window's elements, alive for tagging the mark; the caller recycles them. */
  elements: Map<string, Element>;
  /** Elements read from NOTE. */
  read: number;
  source: 'record' | 'page';
  /** Why the record wasn't used, when it was asked. */
  fallback: RecordFallback | null;
};

const counts: Record<string, number> = {record: 0, page: 0};

export function markFromRecordSnapshot(): Record<string, number> {
  return {...counts};
}

function markFromRecordOn(): boolean {
  return penUpRecordOn() && getSettings().experimental.markFromRecord;
}

type Ask = {notePath: string; page: number; lowest: number; pageSize: PageSize | null; taken: TakenMarks; owned: Rect[]};

async function fromRecord(ask: Ask): Promise<FoundMark | RecordFallback> {
  const {notePath, page, lowest, pageSize, taken, owned} = ask;
  if (!pageSize) {
    return 'noPoints';
  }
  // Not full, the window vouches down to where today's look-back would stop reading.
  const floor = lowest - LOOK_BACK_MAX_READS;
  const plan = recordWindow(recordBelow(notePath, page, lowest), pageSize, rect => owned.some(item => rectsMatch(item, rect)), LOOK_BACK_WINDOW, floor);
  if (!plan.ok) {
    return plan.reason;
  }
  const listed = await readElementNumbers(notePath, page);
  if (!listed) {
    return 'unexplained';
  }
  if (trailStillThere(plan.trails, listed)) {
    return 'unexplained';
  }
  let read = 0;
  const gaps = unexplainedNumbers(listed, plan.from, lowest, plan.known);
  if (gaps.length > MAX_GAP_READS) {
    return plan.from === 1 ? 'tooShort' : 'unexplained';
  }
  if (gaps.length > 0) {
    read += gaps.length;
    if (!(await noMarkCandidates(notePath, page, gaps))) {
      return plan.from === 1 ? 'tooShort' : 'unexplained';
    }
  }
  const reading = readLookBack(plan.window, taken);
  if (!reading) {
    return 'noMark';
  }
  const wanted = reading.strokes.map(id => {
    const stroke = plan.window.find(item => item.id === id);
    const num = recordNumberOf(id);
    return stroke && num !== null ? {id, num, rect: stroke.rect} : null;
  });
  if (wanted.some(item => item === null)) {
    return 'confirm';
  }
  read += wanted.length;
  const elements = await confirmMarkElements(notePath, page, wanted as Array<{id: string; num: number; rect: Rect}>);
  if (!elements) {
    return 'confirm';
  }
  return {window: plan.window, reading, elements, read, source: 'record', fallback: null};
}

/** Today's look-back. */
async function fromPage(ask: Ask): Promise<FoundMark> {
  const {notePath, page, lowest, taken, owned} = ask;
  // A slash alone never ends the reads early: it may be a leg of a caret read next.
  const result = await readLookBackWindow(notePath, page, lookBackNumbers(lowest), window =>
    readLookBackReplace(withoutOwned(window, owned), taken.strikes, {slash: false}) !== null,
  );
  const window = await withLookBackPoints(withoutOwned(result.window, owned), result.elements, taken);
  const endPass1 = startTiming('tag.pass1', {page});
  const reading = readLookBack(window, taken);
  endPass1({found: reading?.kind ?? null});
  return {window, reading, elements: result.elements, read: result.read, source: 'page', fallback: null};
}

export async function findMark(ask: Ask): Promise<FoundMark> {
  let fallback: RecordFallback | null = null;
  if (markFromRecordOn()) {
    try {
      const found = await fromRecord(ask);
      if (typeof found !== 'string') {
        counts.record += 1;
        return found;
      }
      fallback = found;
    } catch (error) {
      logWarn('MarkFromRecord', 'failed, reading the page', error);
      fallback = 'unexplained';
    }
    counts[`fallback.${fallback}`] = (counts[`fallback.${fallback}`] ?? 0) + 1;
  }
  counts.page += 1;
  return {...(await fromPage(ask)), fallback};
}

