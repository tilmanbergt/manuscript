import {useCallback, useMemo, useState} from 'react';
import {userMessage} from '../domain/userMessage';
import {logWarn} from '../utils/log';
import type {FrameStatus} from './frameStatus';

/**
 * The busy flag, progress and status line of a screen that runs one action at a time: `run` sets
 * busy and the progress text and clears the last status, hands the work a way to report progress, and on failure logs the error and shows
 * `userMessage(error, fallback)` (or `errorText` of it); busy and progress clear either way. `onDone` runs
 * inside, so its own failure is shown the same way.
 */
export type BusyRun = <T>(
  progress: string,
  work: (report: (text: string) => void) => Promise<T>,
  options: {
    /** Shown when the error has no message of its own. */
    fallback: string;
    /** The log line of a failure: module and text, e.g. ['Export', 'export failed']. */
    log: [module: string, text: string];
    onDone?: (result: T) => void | Promise<void>;
    /** Turns the message into the status text, e.g. to add a hint. */
    errorText?: (message: string) => string;
  },
) => void;

export function useBusyAction(): {
  busy: boolean;
  /** What the running action does right now. */
  progress: string | null;
  /** With its ×, which clears it. */
  status: FrameStatus | null;
  setStatus: (status: FrameStatus | null) => void;
  run: BusyRun;
} {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<FrameStatus | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const run = useCallback<BusyRun>((first, work, {fallback, log, onDone, errorText}) => {
    setBusy(true);
    setStatus(null);
    setProgress(first);
    work(setProgress)
      .then(async result => {
        await onDone?.(result);
      })
      .catch(error => {
        logWarn(...log, error);
        const message = userMessage(error, fallback);
        setStatus({kind: 'error', text: errorText ? errorText(message) : message});
      })
      .finally(() => {
        setBusy(false);
        setProgress(null);
      });
  }, []);
  const shown = useMemo(() => status && {...status, onDismiss: () => setStatus(null)}, [status]);
  return {busy, progress, status: shown, setStatus, run};
}
