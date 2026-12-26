import {HostQueue} from '../domain/hostQueue';
import {flushPenEditIndex, setIndexFlushGate} from '../storage/penEditStore';
import {addLifeHandler} from '../supernote/penUpListener';
import {logWarn} from '../utils/log';

/**
 * The plugin's own requests to NOTE outside a tag – the pen-up record's point reads, background
 * recognition, the later stroke tagging – one at a time, paused while a tag runs
 * (technical-design-pen-up-record.md §2).
 */
const queue = new HostQueue((label, error) => logWarn('HostWork', 'job failed', label, error));

/** Queues `run`; it starts once the jobs before it are done and no tag holds the queue. */
export function queueHostWork(label: string, run: () => Promise<unknown>): void {
  queue.queue(label, run);
}

/** Holds the queue while a tag runs; returns the release. */
export function holdHostWork(): () => void {
  return queue.hold();
}

export function hostWorkHeld(): boolean {
  return queue.held;
}

// The index is written when no tag runs (technical-design-drawn-numbers-and-index.md §2.2).
setIndexFlushGate(hostWorkHeld);

/**
 * Writes the index whenever the plugin is shown, hidden or stopped: NOTE may end the plugin right
 * after, and what is only in memory would be lost (the pending file covers a tag's new entry).
 */
export function startIndexFlushOnLife(): void {
  addLifeHandler('indexFlush', () => {
    if (!queue.held) {
      flushPenEditIndex().catch(error => logWarn('HostWork', 'index not written on life event', error));
    }
  });
}

export function hostWorkSnapshot(): Record<string, unknown> {
  return queue.snapshot();
}

/** The plugin's own host job running now (label, how long it has run) and how many wait: for the timings. */
export function hostWorkNow(): {job: string | null; jobMs: number | null; queued: number} {
  const running = queue.runningJob();
  return {job: running?.label ?? null, jobMs: running?.ms ?? null, queued: queue.queued};
}
