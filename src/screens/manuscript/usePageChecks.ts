/**
 * The Manuscript card's background checks (technical-design-manuscript-cache.md §4,
 * technical-design-review-speed.md §3), one page at a time, without blocking the card:
 * - **check**: a page shown from the cache is read again with its fingerprint; unchanged keeps its
 *   analysis, changed is read again in full;
 * - **probe**: a page not read yet is found in the cache or as quiet; a page that needs the full
 *   analysis stays unread (the probe never runs it).
 * Anything that writes (or reads in the foreground) first waits for the page being checked (`pause`,
 * `stop`), so the SDK never reads and writes at the same time.
 */
import {useCallback, useEffect, useRef, useState} from 'react';
import {probeMarkerPage, readMarkerPage, type MarkerPageRead} from '../../actions/markerPageAnalysis';
import type {CheckItem} from '../../domain/manuscriptPages';
import {logWarn} from '../../utils/log';

export type CheckMode = CheckItem['mode'];

export interface PageChecks {
  /** Pages waiting to be checked or being checked (their chips are faint). */
  checking: number[];
  /** Adds pages to the queue; `first` puts them at its front (a tapped chip). */
  enqueue: (items: CheckItem[], first?: boolean) => void;
  /** Takes pages out of the queue (read in the foreground meanwhile). */
  forget: (pages: number[]) => void;
  /** Waits for the page being checked, then holds the queue until `resume`. */
  pause: () => Promise<void>;
  resume: () => void;
  /** Waits for the page being checked and empties the queue. */
  stop: () => Promise<void>;
}

export function usePageChecks(
  /** The open note's path, read when a check runs (it is known only once the card has read it). */
  notePathOf: () => string | null,
  /** A page checked or probed; `read` is null when a probe found it needs the full analysis. */
  onChecked: (page: number, read: MarkerPageRead | null, mode: CheckMode) => void,
  onFailed: (page: number, error: unknown) => void,
): PageChecks {
  const [checking, setChecking] = useState<number[]>([]);
  const queue = useRef<CheckItem[]>([]);
  const running = useRef<Promise<void> | null>(null);
  const current = useRef<number | null>(null);
  const paused = useRef(false);
  const alive = useRef(true);
  const handlers = useRef({onChecked, onFailed, notePathOf});
  handlers.current = {onChecked, onFailed, notePathOf};

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      queue.current = [];
    };
  }, []);

  const show = () => alive.current && setChecking(queue.current.map(item => item.page));

  const run = useCallback(() => {
    const notePath = handlers.current.notePathOf();
    // With nothing to do the loop would end before `running` is set, and hold the queue for good.
    if (running.current || paused.current || !notePath || queue.current.length === 0) {
      return;
    }
    running.current = (async () => {
      while (queue.current.length > 0 && !paused.current && alive.current) {
        const item = queue.current[0];
        current.current = item.page;
        try {
          const read =
            item.mode === 'probe'
              ? await probeMarkerPage(notePath, item.page)
              : await readMarkerPage(notePath, item.page, {reuse: true});
          if (alive.current) {
            handlers.current.onChecked(item.page, read, item.mode);
          }
        } catch (error) {
          logWarn('Manuscript', 'page not checked', item.page, item.mode, error);
          if (alive.current) {
            handlers.current.onFailed(item.page, error);
          }
        }
        queue.current = queue.current.filter(waiting => waiting.page !== item.page);
        current.current = null;
        show();
      }
      running.current = null;
    })();
  }, []);

  const enqueue = useCallback(
    (items: CheckItem[], first = false) => {
      const pages = new Set(items.map(item => item.page));
      const rest = queue.current.filter(item => !pages.has(item.page));
      // The page being checked stays where it is (it is read already).
      queue.current =
        first && rest.length > 0 && running.current
          ? [rest[0], ...items.filter(item => item.page !== rest[0].page), ...rest.slice(1)]
          : first
          ? [...items, ...rest]
          : [...rest, ...items];
      show();
      run();
    },
    [run],
  );

  const forget = useCallback((pages: number[]) => {
    const gone = new Set(pages);
    // The page being checked finishes; only waiting pages leave.
    queue.current = queue.current.filter(item => !gone.has(item.page) || item.page === current.current);
    show();
  }, []);

  const pause = useCallback(async () => {
    paused.current = true;
    await running.current;
  }, []);

  const resume = useCallback(() => {
    paused.current = false;
    run();
  }, [run]);

  const stop = useCallback(async () => {
    paused.current = true;
    queue.current = [];
    await running.current;
    show();
    paused.current = false;
  }, []);

  return {checking, enqueue, forget, pause, resume, stop};
}
