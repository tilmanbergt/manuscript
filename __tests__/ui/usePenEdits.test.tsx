// The Review's pen edits (src/screens/manuscript/review/usePenEdits.ts): a nudge is stored after
// a pause, at once when flushed (Adjust… ended), and never lost when the card closes before the
// pause is over; a correction typed while the text is being read survives the recognition's report.
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import type {PenTextState} from '../../src/domain/markerTypes';
import {usePenEdits, type PenEdits} from '../../src/screens/manuscript/review/usePenEdits';

const mockSetEdges = jest.fn(async () => undefined);
const mockSetCorrection = jest.fn(async () => undefined);
jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/actions/penEditReview', () => ({
  setPenEditEdges: (...args: unknown[]) => mockSetEdges(...(args as [])),
  setPenEditCorrection: (...args: unknown[]) => mockSetCorrection(...(args as [])),
  resetRecognition: jest.fn(async () => undefined),
  startSelectMark: jest.fn(async () => undefined),
}));
let mockReport: (id: string, state: PenTextState) => void = () => undefined;
jest.mock('../../src/screens/manuscript/usePenRecognitionQueue', () => ({
  usePenRecognitionQueue: (...args: unknown[]) => {
    mockReport = args[5] as typeof mockReport;
  },
}));

const state = (part: Partial<PenTextState> = {}): PenTextState => ({status: 'done', text: 'red', correctedText: null, edges: null, ...part});

function mount() {
  let hook!: PenEdits;
  function Probe(): null {
    hook = usePenEdits({analyses: {}, loading: false, busy: false, setStatus: () => undefined, stop: async () => undefined});
    return null;
  }
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<Probe />);
  });
  return {current: () => hook, unmount: () => act(() => tree.unmount())};
}

beforeEach(() => {
  jest.useFakeTimers();
  mockSetEdges.mockClear();
});
afterEach(() => jest.useRealTimers());

describe('usePenEdits', () => {
  it('stores a nudge after the pause', () => {
    const hook = mount();
    act(() => hook.current().takeStates({pe: state()}));
    act(() => hook.current().nudge('pe', 0, 1));
    expect(mockSetEdges).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(600));
    expect(mockSetEdges).toHaveBeenCalledWith('pe', [1]);
  });

  it('stores the waiting nudges at once when flushed, and only once', () => {
    const hook = mount();
    act(() => hook.current().takeStates({pe: state()}));
    act(() => hook.current().nudge('pe', 0, 1));
    act(() => hook.current().nudge('pe', 0, 1));
    act(() => hook.current().flushEdges());
    expect(mockSetEdges).toHaveBeenCalledWith('pe', [2]);
    act(() => jest.advanceTimersByTime(600));
    expect(mockSetEdges).toHaveBeenCalledTimes(1);
  });

  it('stores a nudge still waiting when the card closes', () => {
    const hook = mount();
    act(() => hook.current().takeStates({pe: state()}));
    act(() => hook.current().nudge('pe', 1, -1));
    hook.unmount();
    expect(mockSetEdges).toHaveBeenCalledWith('pe', [0, -1]);
  });

  it('keeps a correction typed while the text is being read when the reading fails', () => {
    const hook = mount();
    act(() => hook.current().takeStates({pe: state({status: 'recognizing', text: ''})}));
    act(() => hook.current().correct('pe', 'typed by hand'));
    act(() => mockReport('pe', state({status: 'failed', text: '', correctedText: null})));
    expect(hook.current().penStates.pe).toMatchObject({status: 'failed', correctedText: 'typed by hand'});
  });
});
