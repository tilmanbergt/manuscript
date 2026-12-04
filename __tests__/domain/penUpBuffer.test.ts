import {lassoPartsLine, matchedByOf, strokeRows, tagBufferLine, type PenUp, type ProbeRun} from '../../src/domain/inkProbe';
import {
  bufferCheckLine,
  checkBuffer,
  comparePoints,
  emrToPage,
  existenceLine,
  looksLikePenCoordinates,
  pointsCheckLine,
  summarisePointDiffs,
  writtenAtTap,
  looksLikeLassoTrail,
  existenceSamples,
  extraInside,
  fieldKinds,
  kindOf,
  lookUpInBuffer,
  payloadItems,
  payloadSignature,
  penUpDetailsOf,
} from '../../src/domain/penUpBuffer';

const rect = (left: number, top: number, size = 10) => ({left, top, right: left + size, bottom: top + size});
const penUp = (at: number, extra: Partial<PenUp> = {}): PenUp => ({at, page: 0, uuid: null, numInPage: null, type: 0, rect: null, ...extra});

describe('kindOf and fieldKinds', () => {
  it('names kinds without values', () => {
    expect(kindOf(null)).toBe('null');
    expect(kindOf([1, 2, 3])).toBe('array(3)');
    expect(kindOf('abc')).toBe('string(3)');
    expect(kindOf(7)).toBe('number');
    expect(kindOf({b: [1], a: {c: 1}})).toBe('object{a:object(1),b:array(1)}');
    expect(kindOf(() => 1)).toBe('function');
  });

  it('lists every field of an element', () => {
    expect(fieldKinds({uuid: 'xy', stroke: {points: []}})).toEqual({stroke: 'object{points:array(0)}', uuid: 'string(2)'});
    expect(fieldKinds([1])).toEqual({});
    expect(fieldKinds(null)).toEqual({});
  });

  it('groups elements of the same type and fields, whatever their lengths', () => {
    expect(payloadSignature({type: 0, uuid: 'a', angles: [1]})).toBe(payloadSignature({type: 0, uuid: 'abc', angles: [1, 2]}));
    expect(payloadSignature({type: 0, uuid: 'a'})).not.toBe(payloadSignature({type: 700, uuid: 'a'}));
  });
});

describe('penUpDetailsOf', () => {
  it('reads the extra fields defensively', () => {
    expect(penUpDetailsOf([{uuid: 'u', type: 0, status: 1, layerNum: 0, thickness: 3.5, maxX: 1404, maxY: 1872}], 5)).toEqual([
      {at: 5, uuid: 'u', type: 0, status: 1, layerNum: 0, thickness: 3.5, maxX: 1404, maxY: 1872},
    ]);
    expect(penUpDetailsOf({}, 1)).toEqual([{at: 1, uuid: null, type: null, status: null, layerNum: null, thickness: null, maxX: null, maxY: null}]);
    expect(payloadItems(['x', null, [1]])).toEqual([]);
  });
});

describe('lookUpInBuffer', () => {
  const buffer = [
    penUp(1, {uuid: 'a', numInPage: 4, rect: rect(0, 0)}),
    penUp(2, {uuid: 'b', numInPage: 5, rect: rect(20, 0)}),
    penUp(3, {uuid: 'c', numInPage: 6, rect: rect(40, 0), page: 1}),
  ];

  it('finds strokes by uuid, then by rect, on the page only', () => {
    const found = lookUpInBuffer(
      [
        {uuid: 'a', numInPage: 4, rect: null},
        {uuid: 'other', numInPage: 9, rect: rect(21, 1)},
        {uuid: 'c', numInPage: 6, rect: rect(40, 0)},
      ],
      buffer,
      0,
    );
    expect(found).toEqual({asked: 3, byUuid: 1, byRect: 1, missing: 1, sameNumber: 1});
  });

  it('counts strokes inside a lasso the lasso did not have', () => {
    expect(extraInside({left: 0, top: 0, right: 35, bottom: 20}, [{uuid: 'a', numInPage: 4, rect: rect(0, 0)}], buffer, 0)).toBe(1);
  });
});

describe('checkBuffer', () => {
  it('sorts the buffer and the file into known, gone and unknown', () => {
    const buffer = [
      penUp(10, {uuid: 'a', numInPage: 1, rect: rect(0, 0)}),
      penUp(11, {uuid: 'b', numInPage: 2, rect: rect(20, 0)}),
      penUp(12, {uuid: 'b', numInPage: 2, rect: rect(20, 0)}),
      penUp(13, {uuid: 'x', numInPage: 3, rect: rect(60, 0)}),
    ];
    const check = checkBuffer(buffer, 0, [
      {uuid: 'a', numInPage: 1, rect: rect(0, 0)},
      {uuid: 'z', numInPage: 2, rect: rect(20, 0)},
      {uuid: 'old', numInPage: 0, rect: rect(100, 100)},
    ], 99);
    expect(check).toEqual({
      at: 99,
      page: 0,
      buffered: 3,
      oldestAt: 10,
      stillThere: 2,
      stillThereBy: {uuid: 1, rect: 1},
      lassoTrails: 0,
      gone: 1,
      goneNumbers: [3],
      inFile: 3,
      unknownToBuffer: 1,
    });
    expect(bufferCheckLine(check)).toBe('Buffer: 3 on page · 2 there (by id 1, by place 1) · 1 gone · 3 in file, 1 unknown to it');
  });
});

describe('matched by and the tag buffer line', () => {
  it('says how the audit found each stroke', () => {
    const run: ProbeRun = {
      id: 'r', kind: 'W5', cardOpen: false, page: 0, startedAt: 0, endedAt: 100, calls: 0, failedCalls: 0, cancelMs: [], rows: [], counts: null,
    };
    const rows = strokeRows(run, [penUp(10, {uuid: 'a', rect: rect(0, 0)}), penUp(20, {rect: rect(30, 0)})], [], [
      {uuid: 'a', numInPage: 1, rect: rect(0, 0)},
      {uuid: 'q', numInPage: 2, rect: rect(30, 0)},
    ]);
    expect(rows.map(row => row.by)).toEqual(['uuid', 'rect']);
    expect(matchedByOf(rows)).toEqual({uuid: 1, rect: 1});
  });

  it('summarises a tag against the buffer', () => {
    expect(tagBufferLine(undefined)).toBeNull();
    expect(
      tagBufferLine({
        lasso: {asked: 12, byUuid: 12, byRect: 0, missing: 0, sameNumber: 12, extraInside: 1, readMs: 840},
        mark: {asked: 2, byUuid: 1, byRect: 0, missing: 1, sameNumber: 1, readMs: 410},
      }),
    ).toBe('Buffer knew 12 of 12 lasso strokes (read 840 ms), 1 extra inside · mark 1 of 2 (look-back 410 ms)');
  });
});

describe('existence check', () => {
  it('picks strokes still there and gone, newest first', () => {
    const buffer = [
      penUp(1, {uuid: 'a', numInPage: 1, rect: rect(0, 0)}),
      penUp(2, {uuid: 'b', numInPage: 2, rect: rect(20, 0)}),
      penUp(3, {uuid: 'c', numInPage: 3, rect: rect(40, 0)}),
    ];
    const samples = existenceSamples(buffer, 0, [{uuid: 'a', numInPage: 1, rect: rect(0, 0)}, {uuid: 'x', numInPage: 3, rect: rect(40, 0)}]);
    expect(samples.present.map(stroke => stroke.uuid)).toEqual(['c', 'a']);
    expect(samples.gone.map(stroke => stroke.uuid)).toEqual(['b']);
  });

  it('says how fast each method was and how often it was wrong', () => {
    expect(
      existenceLine({
        at: 0,
        expected: ['present', 'absent'],
        probes: [
          {method: 'numList', ms: 35, answers: ['present', 'absent'], value: 40},
          {method: 'count', ms: 20, answers: [], value: 40},
          {method: 'cache', ms: 8, answers: ['present', 'present']},
          {method: 'points', ms: 50, answers: [], error: 'boom'},
        ],
      }),
    ).toBe('numList 35 ms, all right · count 20 ms · cache 8 ms, 1 wrong · points 50 ms, failed');
    expect(existenceLine({at: 0, expected: null, probes: [{method: 'element', ms: 90, answers: ['present']}]})).toBe('element 90 ms');
  });

  it('lists the parts of the lasso read', () => {
    expect(lassoPartsLine({lasso: {asked: 1, byUuid: 1, byRect: 0, missing: 0, sameNumber: 1, extraInside: 0, readMs: 500, parts: {picture: 300, elements: 200}}})).toBe(
      'Lasso read: picture 300 · elements 200 ms',
    );
    expect(lassoPartsLine(undefined)).toBeNull();
  });
});

describe('lasso trails', () => {
  it('are thin strokes drawn while NOTE takes no handwriting', () => {
    expect(looksLikeLassoTrail(200, false)).toBe(true);
    expect(looksLikeLassoTrail(200, true)).toBe(false);
    expect(looksLikeLassoTrail(400, false)).toBe(false);
    expect(looksLikeLassoTrail(null, false)).toBe(false);
  });

  it('are left out of the buffer checks', () => {
    const buffer = [penUp(1, {uuid: 'a', numInPage: 1, rect: rect(0, 0)}), penUp(2, {uuid: 'l', numInPage: 2, rect: rect(0, 0, 200), lasso: true})];
    const check = checkBuffer(buffer, 0, [{uuid: 'a', numInPage: 1, rect: rect(0, 0)}], 5);
    expect([check.buffered, check.gone, check.lassoTrails]).toEqual([1, 0, 1]);
    expect(extraInside(rect(0, 0, 300), [], buffer, 0)).toBe(1);
  });
});

describe('record points', () => {
  it('turns pen coordinates into page pixels', () => {
    // Dash 1 of the device run: first point 4663 / 11414 lies at x 385, y 416 on the page.
    const [point] = emrToPage([{x: 4663, y: 11414}], 20967, 15725, {width: 1404, height: 1872});
    expect(Math.round(point.x)).toBe(385);
    expect(Math.round(point.y)).toBe(416);
    expect(looksLikePenCoordinates([{x: 4663, y: 11414}], {width: 1404, height: 1872})).toBe(true);
    expect(looksLikePenCoordinates([{x: 385, y: 416}], {width: 1404, height: 1872})).toBe(false);
  });

  it('compares the record with the lasso point by point', () => {
    const diff = comparePoints([{x: 0, y: 0}, {x: 3, y: 4}], [{x: 0, y: 0}, {x: 0, y: 0}, {x: 1, y: 1}]);
    expect(diff).toEqual({recordCount: 2, lassoCount: 3, maxDeltaPx: 5});
    const check = summarisePointDiffs([diff, {recordCount: 4, lassoCount: 4, maxDeltaPx: 0.4}], true, 1);
    expect(check).toEqual({compared: 2, sameCount: 1, maxDeltaPx: 5, converted: true, noPoints: 1});
    expect(pointsCheckLine(check)).toBe('Points: 1 of 2 same count, largest gap 5 px (converted), 1 without points');
    expect(pointsCheckLine(undefined)).toBeNull();
  });

  it('counts recent strokes the written note already lists', () => {
    const buffer = [penUp(1000, {numInPage: 4}), penUp(5000, {numInPage: 5}), penUp(5500, {numInPage: 6, lasso: true}), penUp(5600, {numInPage: 7, page: 2})];
    expect(writtenAtTap(buffer, 0, [5], 6000, 3000)).toEqual({recent: 1, listed: 1});
    expect(writtenAtTap(buffer, 0, [], 6000, 10000)).toEqual({recent: 2, listed: 0});
  });
});
