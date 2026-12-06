import {HostQueue} from '../domain/hostQueue';
import {flushPenEditIndex, setIndexFlushGate} from '../storage/penEditStore';
import {addLifeHandler} from '../supernote/penUpListener';

/**
 * The plugin's own requests to NOTE outside a tag – the pen-up record's point reads, background
 * recognition, the later stroke tagging – one at a time, paused while a tag runs
 * (technical-design-pen-up-record.md §2).
 */
const queue = new HostQueue((label, error) => console.warn('[HostWork] job failed', label, String(error)));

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
      flushPenEditIndex().catch(error => console.warn('[HostWork] index not written on life event', String(error)));
    }
  });
}

export function hostWorkSnapshot(): Record<string, number | boolean> {
  return queue.snapshot();
}
