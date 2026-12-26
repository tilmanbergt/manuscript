import type {PenTextState} from '../../src/domain/markerTypes';
import {isBeingRead, mergeCheckedStates, reportedState} from '../../src/domain/penTextStates';

const state = (part: Partial<PenTextState> = {}): PenTextState => ({status: 'done', text: 'red', correctedText: null, edges: null, ...part});

describe('mergeCheckedStates', () => {
  it('returns the same object when a check brings nothing new', () => {
    const current = {a: state(), b: state({text: 'blue'})};
    expect(mergeCheckedStates(current, {a: state(), b: state({text: 'blue'})})).toBe(current);
  });

  it('takes a changed state and keeps one being recognized', () => {
    const current = {a: state(), b: state({status: 'recognizing', text: ''})};
    const next = mergeCheckedStates(current, {a: state({text: 'green'}), b: state({text: 'old'})});
    expect(next).not.toBe(current);
    expect(next.a.text).toBe('green');
    expect(next.b).toBe(current.b);
  });
});

describe('reportedState', () => {
  it('keeps a correction typed while the text was being read, also when the reading failed', () => {
    const current = state({status: 'recognizing', text: '', correctedText: 'typed'});
    const reported = state({status: 'failed', text: '', correctedText: null});
    expect(reportedState(current, reported, true)).toEqual({...reported, correctedText: 'typed'});
  });

  it('takes the reported correction when none was typed meanwhile (a cleared correction stays cleared)', () => {
    const current = state({status: 'recognizing', correctedText: 'old'});
    expect(reportedState(current, state({text: 'new', correctedText: null}), false).correctedText).toBeNull();
  });

  it('keeps the edges moved meanwhile: a recognition never moves them', () => {
    const current = state({status: 'recognizing', edges: [1, 0]});
    expect(reportedState(current, state({edges: null}), false).edges).toEqual([1, 0]);
  });

  it('takes the report as it is for a pen edit not known yet', () => {
    const reported = state();
    expect(reportedState(undefined, reported, false)).toBe(reported);
  });
});

describe('isBeingRead', () => {
  it('is true while waiting or recognizing, or unknown', () => {
    expect(isBeingRead(undefined)).toBe(true);
    expect(isBeingRead(state({status: 'waiting'}))).toBe(true);
    expect(isBeingRead(state({status: 'recognizing'}))).toBe(true);
    expect(isBeingRead(state({status: 'failed'}))).toBe(false);
    expect(isBeingRead(state())).toBe(false);
  });
});
