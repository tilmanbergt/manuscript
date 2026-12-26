/**
 * The tagging step log for one lasso action (technical-design-mark-number-circles.md §10). The
 * lines are kept in memory while a tag runs and written once no tag holds the host work, so the log
 * costs a tag no file calls; with "Write each step at once" (for a crash) every line is on disk
 * before the call to NOTE it names. Switched off in Settings → Diagnostics, nothing is kept.
 */
import {tagStepLine, type TagAction} from '../domain/tagStepLog';
import {appendTagStepLines, trimTagStepLog} from '../storage/tagStepLogFile';
import {getSettings} from '../storage/settingsFile';
import {hostWorkHeld} from './hostWork';
import {logWarn} from '../utils/log';

export type TagLog = (step: string, data?: Record<string, unknown>) => Promise<void>;

/** No log: for callers and tests without one. */
export const NO_TAG_LOG: TagLog = async () => undefined;

/** How long after a line the kept lines are written, and how often a held write looks again. */
const WRITE_DELAY_MS = 1000;
const WRITE_RETRY_MS = 1000;

let kept: string[] = [];
let writeTimer: ReturnType<typeof setTimeout> | null = null;
let writing: Promise<void> = Promise.resolve();

function scheduleWrite(delay = WRITE_DELAY_MS): void {
  if (writeTimer) {
    clearTimeout(writeTimer);
  }
  writeTimer = setTimeout(() => {
    writeTimer = null;
    if (hostWorkHeld()) {
      scheduleWrite(WRITE_RETRY_MS);
      return;
    }
    flushTagStepLog().catch(error => logWarn('TagStepLog', 'not written', error));
  }, delay);
}

/** Writes the kept lines now (Write Diagnostic Data reads the file right after). */
export function flushTagStepLog(): Promise<void> {
  writing = writing.then(async () => {
    const lines = kept;
    kept = [];
    if (lines.length > 0) {
      await trimTagStepLog();
      await appendTagStepLines(lines);
    }
  });
  return writing;
}

export async function startTagLog(action: TagAction, id: string, data?: Record<string, unknown>): Promise<TagLog> {
  const {logTagSteps, tagStepsAtOnce} = getSettings().diagnostics;
  if (!logTagSteps) {
    return NO_TAG_LOG;
  }
  const start = Date.now();
  if (tagStepsAtOnce) {
    await flushTagStepLog();
    await trimTagStepLog();
  }
  const log: TagLog = async (step, extra) => {
    const line = tagStepLine({at: new Date().toISOString(), action, id, step, t: Date.now() - start, ...(extra ? {data: extra} : {})});
    if (tagStepsAtOnce) {
      await appendTagStepLines([line]);
      return;
    }
    kept.push(line);
    scheduleWrite();
  };
  await log('start', data);
  return log;
}
