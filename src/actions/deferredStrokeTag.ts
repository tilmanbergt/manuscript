/**
 * Tagging a text's strokes after its signs are on the page (technical-design-pen-up-record.md
 * §9): once the pen has rested, on the host queue, with the page-write gate held. The strokes are
 * found again by place; when all are tagged, the entry says so. The same page read counts the
 * strokes written since the lasso that NOTE dropped (§11, the loss counter).
 */
import {updatePenEdit} from '../domain/penEditModel';
import {lossLine} from '../domain/penUpRecord';
import type {Rect} from '../domain/textboxModel';
import {changePenEditIndex} from '../storage/penEditStore';
import {tagStrokesByPlace} from '../supernote/penEditElements';
import {readCurrentNotePath} from '../supernote/noteElements';
import {queueHostWork} from './hostWork';
import {beginPageWrite} from './pageWrites';
import {lastPenUp, recordStrokesSince} from './penUpRecord';
import {startTagLog} from './tagStepLog';
import {logWarn} from '../utils/log';

/** The pen counts as resting after this long without a pen-up. */
const PEN_REST_MS = 1500;
const REST_CHECK_MS = 500;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

const counts = {queued: 0, done: 0, partial: 0, skipped: 0, failed: 0, retried: 0, checked: 0, tagsWithLoss: 0, strokesMissing: 0, strokesNoted: 0};

export type LaterTag = {
  id: string;
  notePath: string;
  page: number;
  wanted: Array<{rect: Rect; role: 'stroke' | 'mark' | 'frame'}>;
  /** When the lasso box closed: strokes the record noted from then on are checked against the page. */
  from: number;
  /** Tries so far; NOTE's "not bound" error is tried again (technical-design-drawn-numbers-and-index.md §4.3). */
  attempt?: number;
};

/** How often a job that NOTE refused as "not bound" is tried again, and after how long. */
const NOT_BOUND_RETRIES = 2;
const NOT_BOUND_RETRY_MS = 5000;
const NOT_BOUND_ERROR = '105';

/** Resolves once no pen-up came for PEN_REST_MS (timers run after a lasso-toolbar tap). */
async function penRests(): Promise<void> {
  for (;;) {
    const quiet = Date.now() - lastPenUp();
    if (quiet >= PEN_REST_MS) {
      return;
    }
    await sleep(Math.max(REST_CHECK_MS, PEN_REST_MS - quiet));
  }
}

async function tagLater(later: LaterTag): Promise<void> {
  const log = await startTagLog('tagLater', later.id, {page: later.page, wanted: later.wanted.length});
  if ((await readCurrentNotePath()) !== later.notePath) {
    counts.skipped += 1;
    await log('end', {outcome: 'otherNote'});
    return;
  }
  const endWrite = beginPageWrite('tagLater');
  try {
    await log('strokes.later');
    const noted = recordStrokesSince(later.notePath, later.page, later.from);
    const result = await tagStrokesByPlace(later.notePath, later.page, later.id, later.wanted, noted);
    if (result.missing) {
      counts.checked += 1;
      counts.strokesNoted += noted.length;
      counts.strokesMissing += result.missing.length;
      counts.tagsWithLoss += result.missing.length > 0 ? 1 : 0;
    }
    const all = result.tagged && result.matched === result.wanted;
    const attempt = later.attempt ?? 0;
    const retry = !result.tagged && (result.error ?? '').includes(NOT_BOUND_ERROR) && attempt < NOT_BOUND_RETRIES;
    if (retry) {
      counts.retried += 1;
      setTimeout(() => tagStrokesAgain({...later, attempt: attempt + 1}), NOT_BOUND_RETRY_MS);
    } else if (all) {
      await changePenEditIndex(current => updatePenEdit(current, later.id, entry => ({...entry, strokesTagged: true})));
      counts.done += 1;
    } else if (result.tagged) {
      counts.partial += 1;
    } else {
      counts.failed += 1;
    }
    const {missing, ...rest} = result;
    await log('end', {
      outcome: retry ? 'retry' : all ? 'tagged' : result.tagged ? 'partial' : 'failed',
      ...rest,
      noted: noted.length,
      missing: missing?.length ?? null,
      missingRects: missing && missing.length > 0 ? missing : undefined,
    });
  } finally {
    endWrite();
  }
}

/** Queues tagging the strokes once the pen rests; the tag that calls it has already ended. */
export function tagStrokesLater(later: LaterTag): void {
  counts.queued += 1;
  tagStrokesAgain(later);
}

function tagStrokesAgain(later: LaterTag): void {
  penRests()
    .then(() => queueHostWork('tagLater', () => tagLater(later)))
    .catch(error => logWarn('DeferredStrokeTag', 'not queued', error));
}

export function deferredStrokeTagSnapshot(): Record<string, number> {
  return {...counts};
}

/** For Settings → Diagnostics: strokes lost while tags ran, in this session. */
export function strokeLossLine(): string {
  return lossLine(counts);
}
