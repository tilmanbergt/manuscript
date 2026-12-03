/**
 * The tagging step log for one lasso action (technical-design-mark-number-circles.md §10): `step`
 * writes a line and waits until it is on disk, so callers put it right before each call to NOTE.
 * Switched off in Settings → Diagnostics, every call does nothing.
 */
import {tagStepLine, type TagAction} from '../domain/tagStepLog';
import {appendTagStepLine, trimTagStepLog} from '../storage/tagStepLogFile';
import {getSettings} from '../storage/settingsFile';

export type TagLog = (step: string, data?: Record<string, unknown>) => Promise<void>;

/** No log: for callers and tests without one. */
export const NO_TAG_LOG: TagLog = async () => undefined;

export async function startTagLog(action: TagAction, id: string, data?: Record<string, unknown>): Promise<TagLog> {
  if (!getSettings().diagnostics.logTagSteps) {
    return NO_TAG_LOG;
  }
  const start = Date.now();
  await trimTagStepLog();
  const log: TagLog = (step, extra) =>
    appendTagStepLine(tagStepLine({at: new Date().toISOString(), action, id, step, t: Date.now() - start, ...(extra ? {data: extra} : {})}));
  await log('start', data);
  return log;
}
