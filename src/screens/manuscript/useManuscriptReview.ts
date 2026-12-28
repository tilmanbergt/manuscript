/**
 * State and flows of the Manuscript card's Review (technical-design-manuscript.md §4.2, §4.6, from
 * the edit-marker review of technical-design-pen-edits.md §3.6): reads the current page when the
 * card opens and further pages on request, recognizes the pen edits of the pages read while it is
 * open, keeps corrections and edge nudges, applies the ready changes of every read page at once,
 * drops changes, and keeps the status line. After an apply the card stays open and the pages are
 * read again. The reading lives here; the pen edits (`review/usePenEdits`), the choices kept while
 * the card is open (`review/useReviewOptions`) and the writes (`review/useReviewWrites`) are parts
 * of their own, put together into one `ManuscriptReview`.
 */
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {DropItem} from '../../actions/editMarkerDrop';
import {
  clearMarkerDiagnostics,
  getEditMarkerCalibration,
  resetEditMarkerCalibration,
  setEditMarkerCalibration,
} from '../../actions/markerCalibration';
import {openCachedNote} from '../../actions/manuscriptCache';
import {withNewParagraphs} from '../../actions/hereOnOpen';
import {openNoteSession, reviewHolds} from '../../actions/note/noteStore';
import {holdHostWork, hostWorkNow} from '../../actions/hostWork';
import {noteOpen, type OpenRecord} from '../../actions/reviewOpenLog';
import {forgetChoices, keepChoice, keptChoices} from '../../actions/reviewChoices';
import {choiceKeys, choicesToRestore, placeKeyOf} from '../../domain/reviewChoiceKeys';
import {currentPenStates, forgetPageSizes, readMarkerPage, type MarkerPageRead} from '../../actions/markerPageAnalysis';
import type {EdgeShift} from '../../domain/edgeShift';
import {
  afterWrite,
  combinePages,
  listChanged,
  openingQueue,
  readPages as readPageList,
  type ManuscriptView,
  type PageReview,
} from '../../domain/manuscriptPages';
import {assembleMarkerPreview} from '../../domain/marks/assemble';
import {createEmptyPreview} from '../../domain/markerText';
import type {Change, EditMarkerCalibration, PenTextState, ReviewChange} from '../../domain/markerTypes';
import type {PunctuationChar} from '../../domain/marks/shapes/punct';
import type {ToDecideItem} from '../../domain/marks/toDecide';
import type {SidemarkKind} from '../../domain/penEditModel';
import {userMessage} from '../../domain/userMessage';
import {updateSettings} from '../../storage/settingsFile';
import {readNoteInfo, type NoteInfo} from '../../supernote/noteElements';
import type {FrameStatus} from '../../ui/ScreenFrame';
import {perfEvent, startTiming, timed} from '../../utils/perf';
import {usePageChecks, type CheckMode} from './usePageChecks';
import {usePenEdits} from './review/usePenEdits';
import {useReviewOptions} from './review/useReviewOptions';
import {useReviewWrites, type NoteWrite} from './review/useReviewWrites';
import {useTimingsExport} from './useTimingsExport';
import {logWarn} from '../../utils/log';

export interface ManuscriptReview {
  note: NoteInfo | null;
  /** Every page's state, assembled with the pen edits' current text. */
  pages: Record<number, PageReview>;
  view: ManuscriptView;
  /** Reads these pages (one after the other); a page read before is read again. */
  readPages: (pages: number[]) => void;
  /** Checks a page read before again, in the background (a tapped chip). */
  recheckPage: (page: number) => void;
  /** Pages being checked in the background (shown from what was read before until then). */
  checking: number[];
  /**
   * Drops changes from a page without applying them (pen edits keep or lose their handwriting),
   * then reads that page again.
   */
  drop: (page: number, items: DropItem[], eraseHandwriting: boolean) => void;
  /** Moves one of a change's edges (its index in `edgeView.edges`) by one character. */
  nudge: (change: ReviewChange, edge: number, delta: number) => void;
  /** Stores a tagged text's nudges still waiting to be stored (Adjust… ended). */
  flushEdges: () => void;
  /** A swap's "Fix capitals" on or off (kept while the review is open). */
  setFixCase: (operationId: string, fixCase: boolean) => void;
  /** A close-up's "Also remove" punctuation on or off (kept while the review is open). */
  setRemovePunct: (operationId: string, removePunct: boolean) => void;
  /** A punctuation circle's mark, picked by the user (kept while the review is open). */
  setPunctChar: (operationId: string, char: PunctuationChar) => void;
  /** "Insert right here": tagged text without a usable mark goes in where its handwriting starts. */
  placeHere: (page: number, id: string) => void;
  /** Pick a mark: these strokes of the page become the text's mark, then the page is read again. */
  linkMark: (page: number, id: string, strokeNums: number[]) => void;
  /**
   * A sidemark becomes "?", a comment or an image (technical-design-comments-images.md §3.3): the
   * entry and its sign change at once, then the page is read again.
   */
  convert: (page: number, id: string, kind: SidemarkKind) => void;
  /**
   * A comment's or image's action (technical-design-comments-images.md §5.2): written at once,
   * then the page is read again. `failure` is shown if the write fails.
   */
  writeNote: (page: number, write: () => Promise<void>, failure: string) => void;
  /** A write that may change the note beyond its page; the note is read again after it. */
  changeNote: (change: NoteWrite) => void;
  /** Read on a comment: its handwriting is recognized now (notes are never recognized unasked). */
  readNote: (id: string, page: number) => void;
  /**
   * Here on a place that stayed open (technical-design-mark-dialogue.md §2.7): a pen edit stores
   * it (`confirmed`, with its edges) and the page is read again; an unclear plain mark becomes the
   * change of the reading chosen (`option`), kept while the review is open.
   */
  here: (page: number, item: ToDecideItem, edges: EdgeShift | null, option?: number) => void;
  /** Ignore an unclear mark: remembered for this page, and the page is read again. */
  ignore: (page: number, item: ToDecideItem) => void;
  /** An unsure place the user said looks right: kept like the other choices, until applied. */
  placeConfirmed: (page: number, change: Change) => boolean;
  confirmPlace: (page: number, change: Change) => void;
  loading: boolean;
  busy: boolean;
  /** How many applies ran while the card is open: the files and the outline follow each one. */
  appliedRound: number;
  status: FrameStatus | null;
  calibration: EditMarkerCalibration;
  changeCalibration: (next: Partial<EditMarkerCalibration>) => void;
  resetCalibration: () => void;
  /** Reads every page read so far again, from scratch (Settings → Calibration: Refresh preview). */
  refresh: () => void;
  /**
   * After an Outline apply or a Clean up: the page shown is read again, the others are checked in
   * the background; unchanged pages keep their analysis.
   */
  recheck: (shown: number) => void;
  timings: ReturnType<typeof useTimingsExport>;
  /** Applies the ready changes of every read page. */
  apply: () => void;
  /** Applies the ready changes of one page only (technical-design-mark-dialogue.md §5.6). */
  applyPage: (page: number) => void;
  /** Recognize the selected pen edit first. */
  setSelectedPenEdit: (id: string | null) => void;
  recognizeAgain: (id: string) => void;
  correct: (id: string, text: string | null) => void;
  /**
   * Select mark: the snippet waits for its mark and the card closes (`onDone`); the next tap of
   * the pen-text button on the mark opens the card again at this change.
   */
  selectMark: (id: string, onDone: () => void) => void;
  penStates: Record<string, PenTextState>;
}

export function useManuscriptReview(): ManuscriptReview {
  const [note, setNote] = useState<NoteInfo | null>(null);
  // Pages as read (previews as the analysis left them; assembled below).
  const [analyses, setAnalyses] = useState<Record<number, PageReview>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [appliedRound, setAppliedRound] = useState(0);
  const [status, setStatus] = useState<FrameStatus | null>({text: 'Reading the page…'});
  const [calibration, setCalibration] = useState<EditMarkerCalibration>(getEditMarkerCalibration);
  const noteRef = useRef<NoteInfo | null>(null);
  // Pages checked after a write of the card's own, or with new paragraphs placed from the index:
  // a change found there is expected, not news.
  const quietChecks = useRef(new Set<number>());
  /** The card open as logged for Write Diagnostic Data; its pages' checks complete it. */
  const openLog = useRef<OpenRecord | null>(null);
  const options = useReviewOptions(busy);
  const {pageRead, forgetOperations, reset: resetOptions} = options;

  const onCheckedRef = useRef<(page: number, result: MarkerPageRead | null, mode: CheckMode) => void>(() => undefined);
  const checks = usePageChecks(
    useCallback(() => noteRef.current?.notePath ?? null, []),
    useCallback((page: number, result: MarkerPageRead | null, mode: CheckMode) => onCheckedRef.current(page, result, mode), []),
    useCallback(() => undefined, []),
  );
  const {enqueue, forget, pause, resume, stop} = checks;
  const pen = usePenEdits({analyses, loading, busy, setStatus, stop});
  const {takeStates, mergeChecked} = pen;

  /** Reads pages one after the other; each shows in the list as soon as it is read. */
  const read = useCallback(
    async (pages: number[], keepStatus = false, reuse = false) => {
      const info = noteRef.current;
      if (!info || pages.length === 0) {
        return;
      }
      setLoading(true);
      let failed = 0;
      for (const page of pages) {
        setAnalyses(current => ({...current, [page]: {state: 'reading'}}));
        if (!keepStatus) {
          setStatus({text: pages.length > 1 ? `Reading page ${page + 1}…` : 'Reading the page…'});
        }
        try {
          const {preview, reused} = await readMarkerPage(info.notePath, page, {reuse});
          // A page whose analysis was kept keeps its choices (they belong to the same operations).
          if (!reused) {
            pageRead(page);
          }
          setAnalyses(current => ({...current, [page]: {state: 'read', preview}}));
          takeStates(preview.base?.penStates ?? {});
        } catch (error) {
          failed += 1;
          logWarn('Manuscript', 'page not read', page, error);
          const message = userMessage(error, `Could not read page ${page + 1}.`);
          setAnalyses(current => ({...current, [page]: {state: 'failed', message}}));
          setStatus({kind: 'error', text: message});
        }
      }
      if (!keepStatus && failed === 0) {
        setStatus(null);
      }
      setLoading(false);
    },
    [pageRead, takeStates],
  );

  // Opening: pages read before show at once from the cache, with the new paragraphs tagged since
  // placed from the index (technical-design-review-fresh-on-open.md §2); the current page is read
  // (or checked, when cached) first, then the cached pages are checked - those with new paragraphs
  // first - and the others probed, nearest first (technical-design-manuscript-cache.md §4,
  // technical-design-review-speed.md §3). Until the first list shows, the plugin's background jobs
  // that haven't started wait (§3.1).
  const openCard = useCallback(() => {
    clearMarkerDiagnostics();
    forgetPageSizes();
    const endFirstList = startTiming('card.firstList');
    const openStart = Date.now();
    const host = hostWorkNow();
    const release = holdHostWork();
    return timed('card.noteInfo', readNoteInfo)
      .then(async info => {
        noteRef.current = info;
        const opened = openCachedNote(info.notePath, info.pageCount);
        const fresh = await withNewParagraphs(info.notePath, opened.pages);
        const cached = fresh.pages;
        const patched = [...fresh.added.keys()];
        const log = noteOpen({
          at: new Date(openStart).toISOString(),
          page: info.currentPage,
          currentFrom: fresh.added.has(info.currentPage) ? 'patched' : cached.has(info.currentPage) ? 'cache' : 'read',
          noteInfoMs: Date.now() - openStart,
          hostJob: host.job,
          hostJobMs: host.jobMs,
          hostQueued: host.queued,
          patched: Object.fromEntries(fresh.added),
        });
        openLog.current = log;
        perfEvent('card.open', {
          page: info.currentPage,
          pageCount: info.pageCount,
          cachedPages: cached.size,
          currentCached: cached.has(info.currentPage),
          shifted: opened.shifted,
          written: opened.written.length,
          patched: patched.length,
          hostJob: host.job,
        });
        if (cached.size > 0) {
          const states = await currentPenStates(
            [...cached.values()].flatMap(preview => Object.keys(preview.base?.penStates ?? {})),
          );
          takeStates({...fresh.states, ...states}, true);
        }
        // Pages the plugin created show as done until their probe says otherwise (§5).
        setAnalyses({
          ...Object.fromEntries(opened.written.map(page => [page, {state: 'read', preview: createEmptyPreview()}])),
          ...Object.fromEntries([...cached].map(([page, preview]) => [page, {state: 'read', preview}])),
        });
        setNote(info);
        const foreground = cached.has(info.currentPage) ? null : info.currentPage;
        if (foreground !== null) {
          await read([foreground]);
        } else {
          setLoading(false);
          setStatus(null);
        }
        endFirstList({fromCache: foreground === null, patched: patched.length});
        log.firstListMs = Date.now() - openStart;
        release();
        // Then every other page in the background: pages with new paragraphs placed from the index
        // first (their check replaces the placing, quietly), written pages, cached pages checked,
        // the rest probed (after a page-count change they are found again by their fingerprint).
        patched.forEach(page => quietChecks.current.add(page));
        const queue = openingQueue(info.currentPage, info.pageCount, [...cached.keys()], foreground, opened.written);
        enqueue([...queue.filter(item => fresh.added.has(item.page)), ...queue.filter(item => !fresh.added.has(item.page))]);
      })
      .catch(error => {
        logWarn('Manuscript', 'note not read', error);
        setLoading(false);
        setStatus({kind: 'error', text: userMessage(error, 'Could not read this note.')});
      })
      .finally(release);
  }, [enqueue, read, takeStates]);

  // Before anything is read: from here until the card closes, only the plugin changes the note.
  useEffect(() => openNoteSession(), []);
  useEffect(() => {
    void openCard();
  }, [openCard]);

  // A page checked in the background: unchanged → only its pen edits' states are new; changed →
  // its new analysis replaces the shown one, and the status line says so when the list differs.
  // A probe that found nothing leaves the page unread ("?"): it needs the full analysis.
  onCheckedRef.current = (page: number, result: MarkerPageRead | null, mode: CheckMode) => {
    if (!result) {
      setAnalyses(current => (current[page]?.state === 'read' ? {...current, [page]: {state: 'unread'}} : current));
      return;
    }
    const {preview, reused} = result;
    const before = analyses[page];
    // New paragraphs placed from the index on opening: did the check keep them?
    const placed = openLog.current?.patched[page];
    if (placed && openLog.current) {
      const listed = new Set((preview.base?.insertions ?? []).map(item => item.penEditId));
      openLog.current.checked = {
        ...openLog.current.checked,
        [page]: {kept: placed.filter(id => listed.has(id)), gone: placed.filter(id => !listed.has(id))},
      };
    }
    mergeChecked(preview.base?.penStates ?? {});
    // Unchanged and shown already: only the pen states were new (a page with placed paragraphs
    // takes the reading, which has none).
    if (reused && before?.state === 'read' && !placed) {
      return;
    }
    if (before?.state === 'read') {
      forgetOperations(new Set(before.preview.changes.map(change => change.id)));
    }
    setAnalyses(current => ({...current, [page]: {state: 'read', preview}}));
    const quiet = quietChecks.current.delete(page);
    if (mode === 'check' && !quiet && listChanged(before, preview)) {
      setStatus({text: `Page ${page + 1} changed since it was read: its list is updated.`});
    }
  };

  // Re-assembled whenever a pen edit's text arrives or changes; no new measuring. An unclear mark
  // the user made a change of with Here goes from To decide to the changes.
  const {penStates} = pen;
  const {chosen, plainShifts, rowOptions} = options;
  const pages = useMemo(() => {
    const assembled: Record<number, PageReview> = {};
    for (const [key, review] of Object.entries(analyses)) {
      const page = Number(key);
      const base = review.state === 'read' ? review.preview.base : null;
      if (review.state !== 'read' || !base) {
        assembled[page] = review;
        continue;
      }
      const made = chosen[page] ?? {};
      const extra = base.toDecide.flatMap(item => {
        const option = made[item.key];
        const change = option === undefined ? null : item.options?.[option]?.change;
        return change ? [change] : [];
      });
      assembled[page] = {
        state: 'read',
        preview: {
          ...assembleMarkerPreview(
            extra.length > 0
              ? {...base, changes: [...base.changes, ...extra], toDecide: base.toDecide.filter(item => made[item.key] === undefined)}
              : base,
            penStates,
            review.preview.fontWarning,
            plainShifts,
            rowOptions,
          ),
          pageText: review.preview.pageText,
        },
      };
    }
    return assembled;
  }, [analyses, chosen, penStates, plainShifts, rowOptions]);
  const view = useMemo(() => combinePages(pages), [pages]);

  // Choices on plain marks outlive the card and a new reading (`actions/reviewChoices.ts`): each
  // one made is kept by its key, and a page read again gets its marks' kept choices back.
  const keys = useMemo(
    () =>
      choiceKeys(
        Object.entries(analyses).flatMap(([page, review]) =>
          review.state === 'read' && review.preview.base ? [{page: Number(page), changes: review.preview.base.changes}] : [],
        ),
      ),
    [analyses],
  );
  const notePathNow = note?.notePath ?? null;
  useEffect(() => {
    if (!notePathNow) {
      return;
    }
    keys.forEach((key, operationId) => {
      const shift = plainShifts[operationId];
      const row = rowOptions[operationId];
      if (shift || row) {
        keepChoice(notePathNow, key, {shift, row});
      }
    });
  }, [keys, notePathNow, plainShifts, rowOptions]);
  const {restore} = options;
  useEffect(() => {
    if (!notePathNow) {
      return;
    }
    choicesToRestore(keys, keptChoices(notePathNow), {shifts: plainShifts, rows: rowOptions}).forEach(item =>
      restore(item.operationId, item.choice),
    );
    // Only when the pages read change: a choice made meanwhile is kept by the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, notePathNow]);

  // "Looks right" on an unsure place: kept with the choices, so it outlives the card; `confirmRound`
  // makes the page draw again when one is given.
  const [confirmRound, setConfirmRound] = useState(0);
  const placeConfirmed = useCallback(
    (page: number, change: Change) => !!notePathNow && confirmRound >= 0 && !!keptChoices(notePathNow).get(placeKeyOf(page, change))?.confirmed,
    [confirmRound, notePathNow],
  );
  const confirmPlace = useCallback(
    (page: number, change: Change) => {
      if (notePathNow) {
        keepChoice(notePathNow, placeKeyOf(page, change), {confirmed: true});
        setConfirmRound(round => round + 1);
      }
    },
    [notePathNow],
  );

  // Status: the font warning of a page read, unless something else is said.
  const shownStatus = status ?? (view.fontWarning ? {text: view.fontWarning} : null);

  const {nudgePlain} = options;
  const nudgePen = pen.nudge;
  const nudge = useCallback(
    (change: ReviewChange, edge: number, delta: number) => {
      if (change.owner) {
        nudgePen(change.owner.penEditId, edge, delta);
      } else {
        nudgePlain(change.id, edge, delta);
      }
    },
    [nudgePen, nudgePlain],
  );

  /**
   * Reads every page read so far again (after a calibration change, an apply or a drop); with
   * `reuse`, pages whose fingerprint is unchanged keep their analysis.
   */
  const rereadAll = useCallback(
    async (keepStatus = false, reuse = true) => {
      await stop();
      clearMarkerDiagnostics();
      resetOptions();
      return read(readPageList(analyses), keepStatus, reuse);
    },
    [analyses, read, resetOptions, stop],
  );

  const readPages = useCallback(
    (list: number[]) => {
      if (!loading && !busy) {
        // A foreground read waits for the page being checked; the checks go on after it.
        forget(list);
        void pause()
          .then(() => read(list))
          .finally(resume);
      }
    },
    [busy, forget, loading, pause, read, resume],
  );

  const recheckPage = useCallback(
    (page: number) => {
      if (!busy && analyses[page]?.state === 'read') {
        enqueue([{page, mode: 'check'}], true);
      }
    },
    [analyses, busy, enqueue],
  );

  // Calibration is kept between sessions so it can be tuned over time (settings file).
  const remember = (next: EditMarkerCalibration) => {
    setCalibration(next);
    updateSettings(current => ({...current, markers: {calibration: next}}));
  };

  const changeCalibration = useCallback(
    (next: Partial<EditMarkerCalibration>) => {
      if (loading || busy) {
        return;
      }
      remember(setEditMarkerCalibration(next));
      void rereadAll();
    },
    [busy, loading, rereadAll],
  );

  const resetCalibration = useCallback(() => {
    if (loading || busy) {
      return;
    }
    remember(resetEditMarkerCalibration());
    void rereadAll();
  }, [busy, loading, rereadAll]);

  const refresh = useCallback(() => {
    if (!loading && !busy) {
      void rereadAll(false, false);
    }
  }, [busy, loading, rereadAll]);

  /**
   * After a write (technical-design-page-workspace-fixes.md F5): the pages written are read again
   * at once, the other pages read before are checked in the background by their fingerprint and
   * keep their analysis and choices when unchanged. Another page count (pages inserted) opens the
   * card's pages again, found by their fingerprint wherever they are now
   * (technical-design-review-speed.md §4.3). `changedOnly`: pages nothing was written on since they
   * were read aren't checked at all.
   */
  const afterWriteOf = useCallback(
    async (written: number[], current: number, keepStatus: boolean, changedOnly = false) => {
      await stop();
      // The note was written already: if its info can't be read, the written pages are still read
      // again (a page that fails shows as failed), so no plan from before the write stays to apply.
      const info = await readNoteInfo().catch(error => {
        logWarn('Manuscript', 'note info not read after a write', error);
        return null;
      });
      if (info && (info.pageCount !== noteRef.current?.pageCount || info.notePath !== noteRef.current?.notePath)) {
        setLoading(true);
        setAnalyses({});
        resetOptions();
        return openCard();
      }
      const path = noteRef.current?.notePath ?? '';
      const {foreground, checks: toCheck} = afterWrite(
        readPageList(analyses).filter(page => !changedOnly || !reviewHolds(path, page)),
        written,
        current,
      );
      forgetOperations(
        new Set(
          foreground.flatMap(page => {
            const review = analyses[page];
            return review?.state === 'read' ? review.preview.changes.map(change => change.id) : [];
          }),
        ),
      );
      await read(foreground, keepStatus, false);
      quietChecks.current.clear();
      toCheck.forEach(item => quietChecks.current.add(item.page));
      enqueue(toCheck);
    },
    [analyses, enqueue, forgetOperations, openCard, read, resetOptions, stop],
  );

  /** After an Outline apply or a Clean up: the page shown read again, the others checked. */
  const recheck = useCallback(
    (shown: number) => {
      if (loading || busy) {
        return;
      }
      afterWriteOf([shown], shown, false, true).catch(error => {
        logWarn('Manuscript', 'recheck failed', error);
        setStatus({kind: 'error', text: userMessage(error, 'Could not read this note.')});
      });
    },
    [afterWriteOf, busy, loading],
  );

  const timings = useTimingsExport(setStatus);

  const writes = useReviewWrites({
    notePath: useCallback(() => noteRef.current?.notePath ?? null, []),
    pages,
    view,
    loading,
    busy,
    setBusy,
    onApplied: useCallback((applied: number[]) => {
      const path = noteRef.current?.notePath;
      if (path) {
        forgetChoices(path, applied);
      }
      setAppliedRound(round => round + 1);
    }, []),
    setStatus,
    stop,
    reread: useCallback((list: number[]) => read(list, true), [read]),
    afterApply: useCallback((applied: number[]) => afterWriteOf(applied, applied[0] ?? 0, true), [afterWriteOf]),
    afterChange: useCallback((changed: number[]) => afterWriteOf(changed, changed[0] ?? 0, true, true), [afterWriteOf]),
    options,
  });

  return {
    ...writes,
    note,
    pages,
    view,
    readPages,
    recheckPage,
    checking: checks.checking,
    nudge,
    flushEdges: pen.flushEdges,
    setFixCase: options.setFixCase,
    setRemovePunct: options.setRemovePunct,
    setPunctChar: options.setPunctChar,
    placeConfirmed,
    confirmPlace,
    readNote: pen.readNote,
    loading,
    busy,
    appliedRound,
    status: shownStatus,
    calibration,
    changeCalibration,
    resetCalibration,
    refresh,
    recheck,
    timings,
    setSelectedPenEdit: pen.setSelectedPenEdit,
    recognizeAgain: pen.recognizeAgain,
    correct: pen.correct,
    selectMark: pen.selectMark,
    penStates,
  };
}
