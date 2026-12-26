/**
 * The one page-write gate of the plugin (`domain/pageWriteGate.ts`,
 * technical-design-ink-timing-probe.md §3): lasso actions hold it while they change the page, page
 * reads that sync the pen-edit index wait for it.
 */
import {PageWriteGate} from '../domain/pageWriteGate';
import {perfEvent} from '../utils/perf';
import {logWarn} from '../utils/log';

/** A read waits at most this long; a tag that takes longer has failed or crashed NOTE. */
export const PAGE_WRITE_WAIT_MS = 20_000;

const gate = new PageWriteGate();

/** Holds the gate while `label` writes onto the page; call the result when the write is saved. */
export function beginPageWrite(label: string): () => void {
  const started = Date.now();
  const end = gate.begin();
  return () => {
    end();
    perfEvent('page.write', {label, ms: Date.now() - started});
  };
}

/** Waits until no lasso action is writing onto a page. */
export async function waitForPageWrites(page: number): Promise<void> {
  const started = Date.now();
  const wait = await gate.idle(PAGE_WRITE_WAIT_MS);
  if (wait.waited) {
    perfEvent('page.waitedForWrite', {page, ms: Date.now() - started, timedOut: wait.timedOut});
  }
  if (wait.timedOut) {
    logWarn('PageWrites', 'read goes on while a write still holds the page', {page});
  }
}
