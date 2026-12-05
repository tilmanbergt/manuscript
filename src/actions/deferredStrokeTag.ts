/**
 * Tagging a text's strokes after its signs are on the page (technical-design-pen-up-record.md
 * §9): once the pen has rested, on the host queue, with the page-write gate held. The strokes are
 * found again by place; when all are tagged, the entry says so.
 */
import {updatePenEdit} from '../domain/penEditModel';
import type {Rect} from '../domain/textboxModel';
import {changePenEditIndex} from '../storage/penEditStore';
import {tagStrokesByPlace} from '../supernote/penEditElements';
import {readCurrentNotePath} from '../supernote/penUpStrokeRead';
import {queueHostWork} from './hostWork';
import {beginPageWrite} from './pageWrites';
import {lastPenUp} from './penUpRecord';
import {startTagLog} from './tagStepLog';

/** The pen counts as resting after this long without a pen-up. */
const PEN_REST_MS = 1500;
const REST_CHECK_MS = 500;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

const counts = {queued: 0, done: 0, partial: 0, skipped: 0, failed: 0};

export type LaterTag = {
  id: string;
  notePath: string;
  page: number;
  wanted: Array<{rect: Rect; role: 'stroke' | 'mark'}>;
};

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
    const result = await tagStrokesByPlace(later.notePath, later.page, later.id, later.wanted);
    const all = result.tagged && result.matched === result.wanted;
    if (all) {
      await changePenEditIndex(current => updatePenEdit(current, later.id, entry => ({...entry, strokesTagged: true})));
      counts.done += 1;
    } else if (result.tagged) {
      counts.partial += 1;
    } else {
      counts.failed += 1;
    }
    await log('end', {outcome: all ? 'tagged' : result.tagged ? 'partial' : 'failed', ...result});
  } finally {
    endWrite();
  }
}

/** Queues tagging the strokes once the pen rests; the tag that calls it has already ended. */
export function tagStrokesLater(later: LaterTag): void {
  counts.queued += 1;
  penRests()
    .then(() => queueHostWork('tagLater', () => tagLater(later)))
    .catch(error => console.warn('[DeferredStrokeTag] not queued', String(error)));
}

export function deferredStrokeTagSnapshot(): Record<string, number> {
  return {...counts};
}
