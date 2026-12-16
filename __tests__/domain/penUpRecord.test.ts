import {
  kindOf,
  markStrokeOf,
  lossLine,
  matchByPlace,
  missingStrokes,
  PenUpRecord,
  recordNumberOf,
  recordStrokeId,
  recordWindow,
  storedStrokeOf,
  trailStillThere,
  unexplainedNumbers,
  type RecordEntry,
} from '../../src/domain/penUpRecord';

const size = {width: 1404, height: 1872};
const rect = (left: number, top: number) => ({left, top, right: left + 10, bottom: top + 60});

function entry(num: number, extra: Partial<RecordEntry> = {}): RecordEntry {
  return {
    at: num * 100,
    notePath: 'A.note',
    page: 0,
    num,
    rect: rect(num * 20, 100),
    kind: 'stroke',
    thickness: 400,
    penColor: 0,
    penType: 10,
    layerNum: 0,
    maxX: 20967,
    maxY: 15725,
    points: null,
    pressures: null,
    error: null,
    ...extra,
  };
}

describe('kindOf', () => {
  it('tells pen strokes, lasso trails and other elements apart', () => {
    expect(kindOf(0, 400)).toBe('stroke');
    expect(kindOf(0, 200)).toBe('trail');
    expect(kindOf(700, 400)).toBe('other');
    expect(kindOf(null, 3000)).toBe('stroke');
  });
});

describe('PenUpRecord', () => {
  it('keeps the newest entries up to its cap', () => {
    const record = new PenUpRecord(3);
    [1, 2, 3, 4].forEach(num => record.add(entry(num)));
    expect(record.size).toBe(3);
    expect(record.find('A.note', 0, 1, rect(20, 100))).toBeNull();
    expect(record.find('A.note', 0, 4, rect(80, 100))?.num).toBe(4);
  });

  it('finds a stroke by note, page, number and place only', () => {
    const record = new PenUpRecord();
    record.add(entry(5));
    expect(record.find('A.note', 0, 5, rect(101, 101))?.num).toBe(5);
    expect(record.find('A.note', 0, 5, rect(140, 100))).toBeNull();
    expect(record.find('B.note', 0, 5, rect(100, 100))).toBeNull();
    expect(record.find('A.note', 1, 5, rect(100, 100))).toBeNull();
    expect(record.find('A.note', 0, 6, rect(100, 100))).toBeNull();
  });

  it('stores points and counts reads and failures', () => {
    const record = new PenUpRecord();
    const first = record.add(entry(1));
    const second = record.add(entry(2));
    record.setPoints(first, {points: [{x: 1, y: 2}], pressures: [5], ms: 40, error: null});
    record.setPoints(second, {points: [], pressures: [], ms: 90, error: 'size -1'});
    expect(record.find('A.note', 0, 1, rect(20, 100))?.points).toEqual([{x: 1, y: 2}]);
    expect(record.find('A.note', 0, 2, rect(40, 100))?.points).toBeNull();
    expect(record.counts).toMatchObject({reads: 2, readFailures: 1, readMsTotal: 130, readMsMax: 90});
  });

  it('notes a stroke NOTE reports twice only once, so its points reach every lookup', () => {
    const record = new PenUpRecord();
    const first = record.add(entry(7));
    // The same stroke again in the same pen-up event, and once more in a later one.
    expect(record.add(entry(7))).toBe(first);
    expect(record.add(entry(7, {at: 750}))).toBe(first);
    record.setPoints(first, {points: [{x: 1, y: 2}], pressures: [5], ms: 40, error: null});
    expect(record.size).toBe(1);
    expect(record.below('A.note', 0, 8)[0].points).toEqual([{x: 1, y: 2}]);
    expect(record.find('A.note', 0, 7, rect(140, 100))?.points).toEqual([{x: 1, y: 2}]);
    expect(record.counts).toMatchObject({added: 1, repeatsInEvent: 1, repeatsLater: 1});
  });

  it('keeps a new stroke under a number seen before: another place or much later', () => {
    const record = new PenUpRecord();
    record.add(entry(7));
    record.add(entry(7, {rect: rect(400, 400)}));
    record.add(entry(7, {at: 700 + 5000}));
    expect(record.size).toBe(3);
  });

  it('lists the entries below a number, highest first, the newest per number', () => {
    const record = new PenUpRecord();
    record.add(entry(3));
    record.add(entry(4));
    record.add(entry(6));
    record.add(entry(4, {at: 999, rect: rect(300, 300)}));
    record.add(entry(2, {page: 1}));
    expect(record.below('A.note', 0, 6).map(item => [item.num, item.at])).toEqual([
      [4, 999],
      [3, 300],
    ]);
  });
});

describe('record entries as strokes', () => {
  it('converts pen coordinates into page pixels', () => {
    const stored = storedStrokeOf(entry(1, {points: [{x: 4663, y: 11414}], pressures: [100]}), size);
    expect(stored?.points).toEqual([385, 416]);
    expect(stored?.pressures).toEqual([100]);
    expect(stored?.thickness).toBe(400);
    expect(storedStrokeOf(entry(1), size)).toBeNull();
  });

  it('keeps points already in page pixels', () => {
    expect(storedStrokeOf(entry(1, {points: [{x: 300, y: 400}]}), size)?.points).toEqual([300, 400]);
  });

  it('gives a window stroke with its points', () => {
    const stroke = markStrokeOf(entry(7, {points: [{x: 300, y: 400}]}), size);
    expect(stroke).toEqual({id: recordStrokeId(7), numInPage: 7, rect: rect(140, 100), points: [{x: 300, y: 400}], straightLine: false});
    expect(markStrokeOf(entry(7, {points: [{x: 1, y: 1}], rect: null}), size)).toBeNull();
  });
});

describe('recordWindow', () => {
  const withPoints = (num: number, extra: Partial<RecordEntry> = {}) => entry(num, {points: [{x: 300, y: 400 + num}], ...extra});
  const nobody = () => false;

  it('takes the newest pen strokes, skipping trails and owned strokes, up to the window size', () => {
    const entries = [withPoints(9, {kind: 'trail'}), withPoints(8), withPoints(7, {rect: rect(500, 500)}), withPoints(6), withPoints(5), withPoints(4)];
    const plan = recordWindow(entries, size, r => r.left === 500, 3);
    expect(plan.ok && plan.window.map(stroke => stroke.numInPage)).toEqual([8, 6, 5]);
    expect(plan.ok && plan.from).toBe(5);
    expect(plan.ok && [...plan.known].sort()).toEqual([5, 6, 7, 8, 9]);
    expect(plan.ok && plan.trails).toEqual([9]);
  });

  it('vouches down to the look-back floor when the window is not full', () => {
    expect(recordWindow([withPoints(3)], size, nobody, 4)).toMatchObject({ok: true, from: 1});
    // Device run 2026-12-05: mark #19 alone above tagged text, lasso from #20; today's look-back
    // reads down to #6 only, so numbers below that never count as unexplained.
    const plan = recordWindow([withPoints(19)], size, nobody, 4, 20 - 14);
    expect(plan.ok && plan.from).toBe(6);
    expect(plan.ok && unexplainedNumbers([1, 2, 3, 4, 5, 6, 15, 19], plan.from, 20, plan.known)).toEqual([15, 6]);
    expect(recordWindow([withPoints(3)], size, nobody, 4, -10)).toMatchObject({from: 1});
  });

  it('falls back on shapes, missing points and an empty record', () => {
    expect(recordWindow([withPoints(5, {kind: 'other'})], size, nobody, 4)).toEqual({ok: false, reason: 'shape'});
    expect(recordWindow([entry(5)], size, nobody, 4)).toEqual({ok: false, reason: 'noPoints'});
    expect(recordWindow([], size, nobody, 4)).toEqual({ok: false, reason: 'empty'});
    expect(recordWindow([withPoints(5, {kind: 'trail'})], size, nobody, 4)).toEqual({ok: false, reason: 'empty'});
  });
});

describe('gaps and ids', () => {
  it('lists the numbers between window and lasso the record does not know', () => {
    expect(unexplainedNumbers([1, 2, 4, 5, 6, 9, 10], 4, 9, new Set([4, 6]))).toEqual([5]);
    expect(unexplainedNumbers([3, 7], 1, 8, new Set([7]))).toEqual([3]);
  });

  it('tells a thin pen stroke from a lasso trail by whether it is still on the page', () => {
    expect(trailStillThere([9], [1, 2, 8])).toBe(false);
    expect(trailStillThere([9], [8, 9])).toBe(true);
  });

  it('maps window ids back to numbers', () => {
    expect(recordNumberOf(recordStrokeId(12))).toBe(12);
    expect(recordNumberOf('a1b2')).toBeNull();
  });
});

describe('matchByPlace', () => {
  const stroke = (left: number, tagId: string | null = null) => ({rect: rect(left, 100), tagId});

  it('finds each place once, skipping doubled places and other texts', () => {
    const a = stroke(0);
    const b = stroke(40);
    const twinA = stroke(200);
    const twinB = stroke(201);
    const other = stroke(300, 'pe-other');
    const found = matchByPlace([a, b, twinA, twinB, other], [
      {rect: rect(0, 100), role: 'stroke'},
      {rect: rect(41, 101), role: 'mark'},
      {rect: rect(200, 100), role: 'stroke'},
      {rect: rect(300, 100), role: 'stroke'},
      {rect: rect(0, 100), role: 'stroke'},
    ], 'pe-me');
    expect(found).toEqual([
      {stroke: a, role: 'stroke'},
      {stroke: b, role: 'mark'},
    ]);
  });

  it('takes a stroke already tagged for this text', () => {
    const mine = stroke(0, 'pe-me');
    expect(matchByPlace([mine], [{rect: rect(0, 100), role: 'stroke'}], 'pe-me')).toEqual([{stroke: mine, role: 'stroke'}]);
  });
});

describe('missingStrokes', () => {
  const noted = (place: {left: number; top: number; right: number; bottom: number}, when: number, kind: 'stroke' | 'trail' = 'stroke'): RecordEntry => ({
    at: when,
    notePath: '/n.note',
    page: 1,
    num: when,
    rect: place,
    kind,
    thickness: kind === 'trail' ? 200 : 400,
    penColor: 0,
    penType: 10,
    layerNum: 0,
    maxX: 20967,
    maxY: 15725,
    points: null,
    pressures: null,
    error: null,
  });
  const a = {left: 100, top: 100, right: 105, bottom: 160};
  const b = {left: 140, top: 100, right: 145, bottom: 160};

  it('names the noted strokes no longer on the page', () => {
    expect(missingStrokes([noted(a, 1), noted(b, 2)], [{left: 101, top: 99, right: 104, bottom: 161}])).toEqual([b]);
  });

  it('keeps only strokes from the moment, of this note and page', () => {
    const record = new PenUpRecord();
    record.add(noted(a, 10));
    record.add(noted(b, 20));
    record.add(noted(b, 30, 'trail'));
    record.add({...noted(b, 40), page: 2});
    expect(record.strokesSince('/n.note', 1, 15).map(item => item.at)).toEqual([20]);
  });
});

describe('lossLine', () => {
  it('says how many strokes were lost in how many tags', () => {
    expect(lossLine({checked: 0, strokesMissing: 0, tagsWithLoss: 0})).toBe('No tag checked for lost strokes yet in this session.');
    expect(lossLine({checked: 1, strokesMissing: 0, tagsWithLoss: 0})).toBe('No strokes lost in 1 checked tag.');
    expect(lossLine({checked: 3, strokesMissing: 1, tagsWithLoss: 1})).toBe('1 stroke lost in 1 of 3 checked tags.');
    expect(lossLine({checked: 3, strokesMissing: 4, tagsWithLoss: 2})).toBe('4 strokes lost in 2 of 3 checked tags.');
  });
});
