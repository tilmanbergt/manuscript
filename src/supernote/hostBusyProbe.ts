/**
 * The busy probe (technical-design-pen-up-record.md §11, timing test): two cheap reads repeated for
 * a few seconds, each timed. While NOTE is still busy after the lasso, they take long; once it is
 * idle, they are quick. One read asks NOTE (the current page), one reads the note file (the
 * element count).
 */
import {PluginCommAPI, PluginFileAPI} from 'sn-plugin-lib';

export type BusySample = {
  /** Milliseconds since `from` when the sample started. */
  t: number;
  pageMs: number;
  countMs: number;
};

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

async function timed(call: () => Promise<unknown>): Promise<number> {
  const start = Date.now();
  try {
    await call();
  } catch {
    // Only the time matters here.
  }
  return Date.now() - start;
}

/** Samples until `untilMs` after `from`, one every `everyMs` at most. */
export async function probeHostBusy(notePath: string, page: number, from: number, untilMs: number, everyMs: number): Promise<BusySample[]> {
  const samples: BusySample[] = [];
  while (Date.now() - from < untilMs) {
    const start = Date.now();
    const pageMs = await timed(() => PluginCommAPI.getCurrentPageNum());
    const countMs = await timed(() => PluginFileAPI.getElementCounts(notePath, page));
    samples.push({t: start - from, pageMs, countMs});
    await sleep(Math.max(0, everyMs - (Date.now() - start)));
  }
  return samples;
}
