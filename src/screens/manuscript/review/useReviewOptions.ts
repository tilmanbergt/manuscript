/**
 * The Review's choices that live only while the card is open: edge nudges of plain marks (a pen
 * edit's are stored with it), a swap's or close-up's row options and the readings chosen for
 * unclear plain marks with Here. They are cleared whenever the pages are read again from scratch.
 */
import {useCallback, useState} from 'react';
import {nudgeShift, type EdgeShift} from '../../../domain/edgeShift';
import type {RowOptions} from '../../../domain/markerAssembly';
import type {PunctuationChar} from '../../../domain/marks/shapes/punct';

export interface ReviewOptions {
  plainShifts: Record<string, EdgeShift>;
  rowOptions: RowOptions;
  /** Unclear plain marks made a change with Here: by page and item, the reading chosen. */
  chosen: Record<number, Record<string, number>>;
  /** Moves one edge of a plain mark's change by `delta` characters. */
  nudgePlain: (operationId: string, edge: number, delta: number) => void;
  setFixCase: (operationId: string, fixCase: boolean) => void;
  setRemovePunct: (operationId: string, removePunct: boolean) => void;
  setPunctChar: (operationId: string, char: PunctuationChar) => void;
  /** Here on an unclear plain mark: the reading chosen, and its edges when they were moved. */
  choose: (page: number, itemKey: string, option: number, operationId: string, edges: EdgeShift | null) => void;
  /** A page read again: its choices start over. */
  pageRead: (page: number) => void;
  /** A page found changed in the background: the nudges of its old changes go. */
  forgetOperations: (operationIds: Set<string>) => void;
  /** Everything starts over (all pages read again). */
  reset: () => void;
}

/** `locked`: busy or applied, when no choice may change. */
export function useReviewOptions(locked: boolean): ReviewOptions {
  const [plainShifts, setPlainShifts] = useState<Record<string, EdgeShift>>({});
  const [rowOptions, setRowOptions] = useState<RowOptions>({});
  const [chosen, setChosen] = useState<Record<number, Record<string, number>>>({});

  const nudgePlain = useCallback(
    (operationId: string, edge: number, delta: number) => {
      if (!locked) {
        setPlainShifts(current => ({...current, [operationId]: nudgeShift(current[operationId], edge, delta)}));
      }
    },
    [locked],
  );

  const setRowOption = useCallback(
    (operationId: string, change: RowOptions[string]) => {
      if (!locked) {
        setRowOptions(current => ({...current, [operationId]: {...current[operationId], ...change}}));
      }
    },
    [locked],
  );
  const setFixCase = useCallback(
    (operationId: string, fixCase: boolean) => setRowOption(operationId, {fixCase}),
    [setRowOption],
  );
  const setRemovePunct = useCallback(
    (operationId: string, removePunct: boolean) => setRowOption(operationId, {removePunct}),
    [setRowOption],
  );
  const setPunctChar = useCallback(
    (operationId: string, char: PunctuationChar) => setRowOption(operationId, {char}),
    [setRowOption],
  );

  const choose = useCallback(
    (page: number, itemKey: string, option: number, operationId: string, edges: EdgeShift | null) => {
      if (locked) {
        return;
      }
      setChosen(current => ({...current, [page]: {...current[page], [itemKey]: option}}));
      if (edges && edges.length > 0) {
        setPlainShifts(current => ({...current, [operationId]: edges}));
      }
    },
    [locked],
  );

  const pageRead = useCallback((page: number) => {
    setChosen(current => ({...current, [page]: {}}));
  }, []);

  const forgetOperations = useCallback((operationIds: Set<string>) => {
    setPlainShifts(current => Object.fromEntries(Object.entries(current).filter(([id]) => !operationIds.has(id))));
  }, []);

  const reset = useCallback(() => {
    setPlainShifts({});
    setRowOptions({});
    setChosen({});
  }, []);

  return {
    plainShifts,
    rowOptions,
    chosen,
    nudgePlain,
    setFixCase,
    setRemovePunct,
    setPunctChar,
    choose,
    pageRead,
    forgetOperations,
    reset,
  };
}
