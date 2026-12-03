/**
 * The tagging step log for one lasso action (technical-design-mark-number-circles.md §10): `step`
 * writes a line and waits until it is on disk, so callers put it right before each call to NOTE.
 * Switched off in Settings → Diagnostics, nothing is written to the file; while the ink timing
 * probe records, every step also goes to its timeline.
 */
import {tagStepLine, type TagAction} from '../domain/tagStepLog';
import {appendTagStepLine, trimTagStepLog} from '../storage/tagStepLogFile';
import {getSettings} from '../storage/settingsFile';
import {isRecording, probeTagStep} from './inkProbe';

export type TagLog = (step: string, data?: Record<string, unknown>) => Promise<void>;

/** No log: for callers and tests without one. */
export const NO_TAG_LOG: TagLog = async () => undefined;

export async function startTagLog(action: TagAction, id: string, data?: Record<string, unknown>): Promise<TagLog> {
  const toFile = getSettings().diagnostics.logTagSteps;
  // The ink timing probe takes every step too, while it records (technical-design-ink-timing-probe.md §4).
  const toProbe = isRecording();
  if (!toFile && !toProbe) {
    return NO_TAG_LOG;
  }
  const start = Date.now();
  if (toFile) {
    await trimTagStepLog();
  }
  const log: TagLog = async (step, extra) => {
    if (toProbe) {
      probeTagStep(id, step, extra);
    }
    if (toFile) {
      await appendTagStepLine(tagStepLine({at: new Date().toISOString(), action, id, step, t: Date.now() - start, ...(extra ? {data: extra} : {})}));
    }
  };
  await log('start', data);
  return log;
}
