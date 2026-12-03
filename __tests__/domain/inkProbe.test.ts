import {
  countsLine,
  countsOf,
  isProbeUserData,
  matchStrokes,
  missingByPhase,
  payloadShape,
  penUpsOf,
  phaseOf,
  probeUserData,
  pushCapped,
  runPenUps,
  strokeRows,
  timerGaps,
  timerGapsLine,
  waitsLine,
  type PenUp,
  type ProbeMark,
  type ProbeRun,
} from '../../src/domain/inkProbe';

const rect = (left: number, top: number) => ({left, top, right: left + 10, bottom: top + 40});
const penUp = (at: number, overrides: Partial<PenUp> = {}): PenUp => ({
  at,
  page: 4,
  uuid: null,
  numInPage: null,
  type: 0,
  rect: null,
  ...overrides,
});

describe('penUpsOf', () => {
  it('reads the fields it knows, the rect from recognizeResult', () => {
    const payload = [
      {
        uuid: 'u1',
        pageNum: 4,
        numInPage: 12,
        type: 0,
        recognizeResult: {up_left_point_x: 1, up_left_point_y: 2, down_right_point_x: 3, down_right_point_y: 4},
      },
    ];
    expect(penUpsOf(payload, 100)).toEqual([
      {at: 100, page: 4, uuid: 'u1', numInPage: 12, type: 0, rect: {left: 1, top: 2, right: 3, bottom: 4}},
    ]);
  });

  it('copes with an unknown shape', () => {
    expect(penUpsOf(null, 1)).toEqual([]);
    expect(penUpsOf({foo: 'bar'}, 1)).toEqual([{at: 1, page: null, uuid: null, numInPage: null, type: null, rect: null}]);
    expect(penUpsOf(['x', 3], 1)).toEqual([]);
  });

  it('records the payload shape', () => {
    expect(payloadShape([{b: 1, a: 2}])).toEqual({isArray: true, length: 1, keys: ['a', 'b']});
    expect(payloadShape(undefined)).toEqual({isArray: false, length: 0, keys: []});
  });
});

describe('phaseOf', () => {
  const marks: ProbeMark[] = [
    {at: 100, source: 'run:a', name: 'run'},
    {at: 200, source: 'run:a', name: 'save.start'},
    {at: 300, source: 'run:a', name: 'save.end', ok: true},
  ];

  it('names the call running at that time', () => {
    expect(phaseOf(250, marks)).toBe('during save');
  });

  it('names the last step before it otherwise', () => {
    expect(phaseOf(150, marks)).toBe('after run');
    expect(phaseOf(350, marks)).toBe('after save.end');
    expect(phaseOf(50, marks)).toBe('before');
  });

  it('reads tag steps as the call that follows them', () => {
    const tag: ProbeMark[] = [
      {at: 10, source: 'tag:x', name: 'strokes.tag'},
      {at: 20, source: 'tag:x', name: 'insert'},
    ];
    expect(phaseOf(25, tag)).toBe('after insert');
  });
});

describe('matchStrokes', () => {
  it('finds strokes by uuid, then by rect, each page stroke once', () => {
    const fates = matchStrokes(
      [penUp(1, {uuid: 'a'}), penUp(2, {rect: rect(100, 100)}), penUp(3, {rect: rect(100, 100)}), penUp(4)],
      [
        {uuid: 'a', numInPage: 1, rect: rect(0, 0)},
        {uuid: 'z', numInPage: 2, rect: {left: 102, top: 99, right: 111, bottom: 141}},
      ],
    );
    expect(fates).toEqual(['inFile', 'inFile', 'notInFile', 'unknown']);
    expect(countsOf(fates)).toEqual({recorded: 4, inFile: 2, notInFile: 1, unknown: 1});
  });
});

describe('a run', () => {
  const run: ProbeRun = {
    id: 'r',
    kind: 'W3',
    cardOpen: false,
    page: 4,
    startedAt: 1000,
    endedAt: 2000,
    calls: 0,
    failedCalls: 0,
    cancelMs: [],
    rows: [],
    counts: null,
  };

  it('takes only its own strokes: in time, on its page, pen strokes', () => {
    const all = [penUp(900), penUp(1100), penUp(1200, {page: 3}), penUp(1300, {type: 700}), penUp(2100)];
    expect(runPenUps(run, all).map(item => item.at)).toEqual([1100]);
  });

  it('builds its rows and says where the missing strokes were written', () => {
    const marks: ProbeMark[] = [
      {at: 1000, source: 'run:r', name: 'run'},
      {at: 1200, source: 'run:r', name: 'save.start'},
      {at: 1400, source: 'run:r', name: 'save.end', ok: true},
    ];
    const rows = strokeRows(run, [penUp(1100, {rect: rect(0, 0)}), penUp(1300, {rect: rect(50, 0)})], marks, [
      {uuid: null, numInPage: 1, rect: rect(0, 0)},
    ]);
    expect(rows.map(row => [row.t, row.phase, row.fate])).toEqual([
      [100, 'after run', 'inFile'],
      [300, 'during save', 'notInFile'],
    ]);
    expect(missingByPhase(rows)).toEqual([{phase: 'during save', count: 1}]);
    expect(missingByPhase([{...rows[1], fateAgain: 'inFile'}], true)).toEqual([]);
  });

  it('says its counts in one line', () => {
    expect(countsLine({recorded: 42, inFile: 39, notInFile: 3, unknown: 0})).toBe('Recorded 42 · in file 39 · not in file 3');
    expect(countsLine({recorded: 2, inFile: 0, notInFile: 0, unknown: 2})).toBe(
      'Recorded 2 · in file 0 · not in file 0 · unknown 2',
    );
  });
});

describe('helpers', () => {
  it('keeps a ring at its size', () => {
    const list = [1, 2, 3];
    expect(pushCapped(list, 4, 3)).toBe(1);
    expect(list).toEqual([2, 3, 4]);
  });

  it('marks the probe elements', () => {
    expect(isProbeUserData(probeUserData('r1'))).toBe(true);
    expect(isProbeUserData('pe:x:snippet')).toBe(false);
    expect(isProbeUserData(null)).toBe(false);
  });
});

describe('timer stalls', () => {
  it('finds the gaps longer than 1.5 s, also at the start and the end', () => {
    const beats = [1500, 2000, 2500, 9000, 9500];
    expect(timerGaps(beats, 1000, 13000)).toEqual([
      {t: 1500, ms: 6500},
      {t: 8500, ms: 3500},
    ]);
    expect(timerGaps([], 0, 1000)).toEqual([]);
  });

  it('says them in one line', () => {
    expect(timerGapsLine([{t: 0, ms: 2000}, {t: 5000, ms: 8200}])).toBe('Timers stalled 2× · longest 8.2 s');
    expect(timerGapsLine([])).toBeNull();
    expect(timerGapsLine(undefined)).toBeNull();
  });
});

describe('waits for a pause', () => {
  it('says them in one line', () => {
    expect(waitsLine([120, 6200, 300])).toBe('Waited for a pause 3× · longest 6.2 s');
    expect(waitsLine(undefined)).toBeNull();
  });
});
