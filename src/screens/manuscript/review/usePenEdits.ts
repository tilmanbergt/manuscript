/**
 * The pen edits of the Review (technical-design-pen-edits.md §3.6, technical-design-review-speed.md
 * §6): their current texts and states, recognized in the background page by page (the selected one
 * first, comments only when asked), corrections, Recognize again, edge nudges (stored once the taps
 * stop) and Select mark. A change is shown at once and stored in the plugin folder behind it.
 */
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  resetRecognition,
  setPenEditCorrection,
  setPenEditEdges,
  startSelectMark,
} from '../../../actions/penEditReview';
import {nudgeShift, type EdgeShift} from '../../../domain/edgeShift';
import {isBeingRead, mergeCheckedStates, reportedState} from '../../../domain/penTextStates';
import {readPages as readPageList, type PageReview} from '../../../domain/manuscriptPages';
import type {PenTextState} from '../../../domain/markerTypes';
import type {FrameStatus} from '../../../ui/frameStatus';
import {usePenRecognitionQueue} from '../usePenRecognitionQueue';
import {logWarn} from '../../../utils/log';

export interface PenEdits {
  penStates: Record<string, PenTextState>;
  /** States read with a page: they replace what was known of these pen edits (`all`: of every one). */
  takeStates: (states: Record<string, PenTextState>, all?: boolean) => void;
  /** States of a page checked in the background: a recognition running keeps its state. */
  mergeChecked: (states: Record<string, PenTextState>) => void;
  setSelectedPenEdit: (id: string | null) => void;
  recognizeAgain: (id: string) => void;
  correct: (id: string, text: string | null) => void;
  /** Moves one of a pen edit's edges by `delta` characters. */
  nudge: (id: string, edge: number, delta: number) => void;
  /** Stores the nudges still waiting to be stored, now. */
  flushEdges: () => void;
  selectMark: (id: string, onDone: () => void) => void;
  readNote: (id: string, page: number) => void;
}

type Options = {
  analyses: Record<number, PageReview>;
  loading: boolean;
  busy: boolean;
  setStatus: (status: FrameStatus | null) => void;
  /** Stops the background checks (before Select mark closes the card). */
  stop: () => Promise<void>;
};

export function usePenEdits({analyses, loading, busy, setStatus, stop}: Options): PenEdits {
  const [penStates, setPenStates] = useState<Record<string, PenTextState>>({});
  const [selectedPenId, setSelectedPenId] = useState<string | null>(null);

  const takeStates = useCallback((states: Record<string, PenTextState>, all = false) => {
    setPenStates(current => (all ? states : {...current, ...states}));
  }, []);

  const mergeChecked = useCallback((states: Record<string, PenTextState>) => {
    setPenStates(current => mergeCheckedStates(current, states));
  }, []);

  const updatePenState = useCallback(
    (id: string, state: PenTextState) => {
      if (state.keptEarlier) {
        setStatus({kind: 'result', text: 'Could not read it again: the earlier text stays.'});
      }
      setPenStates(current => ({...current, [id]: state}));
    },
    [setStatus],
  );

  // The pen edits of every read page, page by page, and the page each is on.
  const penPages = useMemo(() => {
    const result = new Map<string, number>();
    for (const page of readPageList(analyses)) {
      const review = analyses[page];
      if (review.state === 'read') {
        review.preview.penEdits.forEach(penEdit => result.set(penEdit.id, page));
      }
    }
    return result;
  }, [analyses]);
  // Comments asked to be read (Read): recognized like tagged text, first.
  const [notesToRead, setNotesToRead] = useState<Map<string, number>>(new Map());
  const recognizable = useMemo(() => new Map([...notesToRead, ...penPages]), [notesToRead, penPages]);
  const penOrder = useMemo(() => [...recognizable.keys()], [recognizable]);
  // Corrections typed while their text was still being read: they win over the recognition's report.
  const correctedMeanwhile = useRef(new Set<string>());
  const reportRecognition = useCallback(
    (id: string, state: PenTextState) => {
      if (state.keptEarlier) {
        setStatus({kind: 'result', text: 'Could not read it again: the earlier text stays.'});
      }
      const meanwhile = correctedMeanwhile.current.has(id);
      if (!isBeingRead(state)) {
        correctedMeanwhile.current.delete(id);
      }
      setPenStates(current => ({...current, [id]: reportedState(current[id], state, meanwhile)}));
    },
    [setStatus],
  );
  usePenRecognitionQueue(penOrder, selectedPenId, penStates, recognizable, busy || loading, reportRecognition);
  const readNote = useCallback((id: string, page: number) => {
    setNotesToRead(current => new Map([...current, [id, page]]));
    setPenStates(current => (current[id] ? {...current, [id]: {...current[id], status: 'waiting', text: '', correctedText: current[id].correctedText}} : current));
  }, []);

  const store = useCallback(
    (id: string, write: () => Promise<void>, state: PenTextState) => {
      updatePenState(id, state);
      write().catch(error => {
        logWarn('Manuscript', 'pen edit not stored', error);
        setStatus({kind: 'error', text: 'The change to this pen edit could not be stored; it applies only now.'});
      });
    },
    [setStatus, updatePenState],
  );

  const recognizeAgain = useCallback(
    (id: string) => {
      const current = penStates[id];
      if (current) {
        // The text and the correction stay until a new text arrives (review-speed §6.1).
        store(id, () => resetRecognition(id), {...current, status: 'waiting'});
      }
    },
    [penStates, store],
  );

  const correct = useCallback(
    (id: string, text: string | null) => {
      const current = penStates[id];
      if (current) {
        const correctedText = text === null ? null : text.trim();
        if (isBeingRead(current)) {
          correctedMeanwhile.current.add(id);
        }
        store(id, () => setPenEditCorrection(id, correctedText), {...current, correctedText});
      }
    },
    [penStates, store],
  );

  // A pen edit's nudges are stored once the taps stop (they come in runs), and at once when Adjust…
  // ends or the card closes, so no nudge is lost.
  const edgeWrites = useRef(new Map<string, {timer: ReturnType<typeof setTimeout>; edges: EdgeShift}>());
  const storeEdges = useCallback(
    (id: string, edges: EdgeShift) => {
      setPenEditEdges(id, edges).catch(error => {
        logWarn('Manuscript', 'edges not stored', error);
        setStatus({kind: 'error', text: 'The moved edge could not be stored; it applies only now.'});
      });
    },
    [setStatus],
  );
  const flushEdges = useCallback(() => {
    const writes = edgeWrites.current;
    writes.forEach(({timer, edges}, id) => {
      clearTimeout(timer);
      storeEdges(id, edges);
    });
    writes.clear();
  }, [storeEdges]);
  const flushRef = useRef(flushEdges);
  flushRef.current = flushEdges;
  useEffect(() => () => flushRef.current(), []);

  // Several nudges in one go (Adjust…'s Cancel takes them all back) each build on the last.
  const latest = useRef(penStates);
  latest.current = penStates;
  const nudge = useCallback(
    (id: string, edge: number, delta: number) => {
      const current = latest.current[id];
      if (busy || !current) {
        return;
      }
      const edges = nudgeShift(current.edges, edge, delta);
      latest.current = {...latest.current, [id]: {...current, edges}};
      updatePenState(id, {...current, edges});
      const pending = edgeWrites.current.get(id);
      if (pending) {
        clearTimeout(pending.timer);
      }
      edgeWrites.current.set(id, {
        edges,
        timer: setTimeout(() => {
          edgeWrites.current.delete(id);
          storeEdges(id, edges);
        }, 500),
      });
    },
    [busy, storeEdges, updatePenState],
  );

  const selectMark = useCallback(
    (id: string, onDone: () => void) => {
      if (loading || busy) {
        return;
      }
      stop()
        .then(() => startSelectMark(id, 'review'))
        .then(onDone)
        .catch(error => {
          logWarn('Manuscript', 'select mark not stored', error);
          setStatus({kind: 'error', text: 'Could not remember the text for Select mark. Please try again.'});
        });
    },
    [busy, loading, setStatus, stop],
  );

  return {
    penStates,
    takeStates,
    mergeChecked,
    setSelectedPenEdit: setSelectedPenId,
    recognizeAgain,
    correct,
    nudge,
    flushEdges,
    selectMark,
    readNote,
  };
}
