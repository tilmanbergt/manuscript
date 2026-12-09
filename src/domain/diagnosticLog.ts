import {boundedLog} from './boundedLog';

/**
 * A bounded in-memory record of diagnostic log entries for one run of a feature (for example one
 * edit-marker preview). The entries are written to a file only when the user asks for it, so a
 * run's full trace can be read without `adb logcat`.
 *
 * When the limit is reached, further entries are counted but not kept, so the start of a run -
 * usually the most telling part - survives.
 */

export type DiagnosticEntry = {
  /** Milliseconds since the log was last cleared. */
  atMs: number;
  stage: string;
  payload?: unknown;
};

export type DiagnosticSnapshot = {
  entries: DiagnosticEntry[];
  droppedCount: number;
};

export type DiagnosticLog = {
  clear: () => void;
  add: (stage: string, payload?: unknown) => void;
  snapshot: () => DiagnosticSnapshot;
};

export function createDiagnosticLog(maxEntries: number, now: () => number = Date.now): DiagnosticLog {
  const log = boundedLog<DiagnosticEntry>(maxEntries, 'first');
  let startedAt = now();
  return {
    clear() {
      log.clear();
      startedAt = now();
    },
    add(stage, payload) {
      log.add(payload === undefined ? {atMs: now() - startedAt, stage} : {atMs: now() - startedAt, stage, payload});
    },
    snapshot: () => ({entries: log.entries(), droppedCount: log.droppedCount()}),
  };
}
