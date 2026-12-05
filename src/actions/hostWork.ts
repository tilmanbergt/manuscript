import {HostQueue} from '../domain/hostQueue';

/**
 * The plugin's own requests to NOTE outside a tag – the pen-up record's point reads, background
 * recognition, the ink probe's reads – one at a time, paused while a tag runs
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

export function hostWorkSnapshot(): Record<string, number | boolean> {
  return queue.snapshot();
}
