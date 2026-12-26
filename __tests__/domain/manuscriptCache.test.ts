import {
  cachedOutline,
  cachedPage,
  cacheState,
  poolHit,
  rememberWrittenPages,
  clearCacheForTests,
  forgetPages,
  openCachedNote,
  mayHaveLinks,
  rememberLink,
  rememberOutline,
  rememberPage,
} from '../../src/actions/manuscriptCache';
import {afterWrite, checkOrder, listChanged, openingQueue, relocatePreview} from '../../src/domain/manuscriptPages';
import {assembleMarkerPreview} from '../../src/domain/marks/assemble';
import type {MarkerPreviewBase} from '../../src/domain/markerTypes';
import type {EditMarkerPreview} from '../../src/domain/markerTypes';
import {pageFingerprint, snippetIdsOnPage, type FingerprintElement} from '../../src/domain/pageFingerprint';
import {countEvents, createPerfLog, summarizePerf} from '../../src/domain/perfLog';


const textbox = (text: string, num = 1, left = 100): FingerprintElement => ({
  type: 500,
  numInPage: num,
  layerNum: 0,
  userData: null,
  textBox: {
    textContentFull: text,
    textRect: {left, top: 200, right: left + 500, bottom: 260},
    fontSize: 40,
    textBold: 0,
    textItalics: 0,
    textFrameStyle: 0,
    textAlign: 0,
  },
});
const stroke = (num: number, userData: string | null = null): FingerprintElement & {uuid: string} => ({
  uuid: `u-${Math.random()}`,
  type: 0,
  numInPage: num,
  layerNum: 0,
  userData,
  recognizeResult: {
    predict_name: 'line',
    up_left_point_x: 10,
    up_left_point_y: 20,
    down_right_point_x: 300,
    down_right_point_y: 24,
  },
});
const calibration = {offsetX: 0, widthAdjustment: 0};

describe('page fingerprint', () => {
  const page = [textbox('One two three.'), stroke(2)];
  const fingerprint = pageFingerprint(page, [], calibration);

  it('is the same for the same page, whatever the uuids', () => {
    expect(pageFingerprint([textbox('One two three.'), stroke(2)], [], calibration)).toBe(fingerprint);
  });

  it('changes with the text, a rect, a number, userData, a new element or the calibration', () => {
    expect(pageFingerprint([textbox('One two four.'), stroke(2)], [], calibration)).not.toBe(fingerprint);
    expect(pageFingerprint([textbox('One two three.', 1, 120), stroke(2)], [], calibration)).not.toBe(fingerprint);
    expect(pageFingerprint([textbox('One two three.', 3), stroke(2)], [], calibration)).not.toBe(fingerprint);
    expect(pageFingerprint([textbox('One two three.'), stroke(2, 'tag')], [], calibration)).not.toBe(fingerprint);
    expect(pageFingerprint([...page, stroke(3)], [], calibration)).not.toBe(fingerprint);
    expect(pageFingerprint(page, [], {offsetX: 5, widthAdjustment: 0})).not.toBe(fingerprint);
  });

  it('keeps the element order', () => {
    expect(pageFingerprint([stroke(2), textbox('One two three.')], [], calibration)).not.toBe(fingerprint);
  });

  it('changes with a pen edit state or mark, not with the order of entries', () => {
    const a = {id: 'a', state: 'active', number: 1, mark: null};
    const b = {id: 'b', state: 'active', number: 2, mark: {kind: 'caret'}};
    const both = pageFingerprint(page, [a, b], calibration);
    expect(pageFingerprint(page, [b, a], calibration)).toBe(both);
    expect(pageFingerprint(page, [a, {...b, state: 'applied'}], calibration)).not.toBe(both);
    expect(pageFingerprint(page, [a, {...b, mark: {kind: 'replace'}}], calibration)).not.toBe(both);
  });

  it('finds the snippet ids on a page', () => {
    const ids = snippetIdsOnPage([stroke(1, 'x:a'), stroke(2, 'x:b'), stroke(3)], data =>
      data?.startsWith('x:') ? data.slice(2) : null,
    );
    expect([...ids]).toEqual(['a', 'b']);
  });
});

describe('check order and list changes', () => {
  it('checks the current page first, then the nearest', () => {
    expect(checkOrder(4, [0, 2, 4, 5, 9, 3])).toEqual([4, 3, 5, 2, 0, 9]);
    expect(checkOrder(0, [3, 3, 1])).toEqual([1, 3]);
  });

  it('opening: every other page, nearest first; cached pages checked, the rest probed', () => {
    expect(openingQueue(2, 5, [0, 3], 2)).toEqual([
      {page: 1, mode: 'probe'},
      {page: 3, mode: 'check'},
      {page: 0, mode: 'check'},
      {page: 4, mode: 'probe'},
    ]);
    // The current page shown from the cache is checked first.
    expect(openingQueue(1, 3, [1], null)).toEqual([
      {page: 1, mode: 'check'},
      {page: 0, mode: 'probe'},
      {page: 2, mode: 'probe'},
    ]);
    // Pages the plugin created go first.
    expect(openingQueue(0, 4, [], 0, [3]).map(item => item.page)).toEqual([3, 1, 2]);
  });

  const preview = (kinds: string[], result = 'a b'): EditMarkerPreview =>
    ({
      changes: kinds.map((kind, index) => ({id: `op${index}`, kind, uuid: 'tb'})),
      results: {tb: {segments: [{text: result}], at: {}, changes: kinds.length}},
      toDecide: [],
    } as unknown as EditMarkerPreview);

  it('tells when a page shows a different list', () => {
    const before = {state: 'read' as const, preview: preview(['delete'])};
    expect(listChanged(before, preview(['delete']))).toBe(false);
    expect(listChanged(before, preview(['delete', 'space']))).toBe(true);
    expect(listChanged(before, preview(['delete'], 'a c'))).toBe(true);
    expect(listChanged(undefined, preview([]))).toBe(true);
  });
});

describe('manuscript cache', () => {
  beforeEach(clearCacheForTests);
  const preview = {changes: []} as unknown as EditMarkerPreview;

  it('keeps pages per note; a page-count change forgets the page numbers, not the pool', () => {
    expect(openCachedNote('/n.note', 5).pages.size).toBe(0);
    rememberPage('/n.note', 2, 'fp', preview);
    rememberPage('/n.note', 0, 'fp0', preview);
    expect([...openCachedNote('/n.note', 5).pages.keys()]).toEqual([0, 2]);
    expect(cachedPage('/n.note', 2)?.fingerprint).toBe('fp');
    const shifted = openCachedNote('/n.note', 6);
    expect([shifted.pages.size, shifted.shifted]).toEqual([0, true]);
    expect(cachedPage('/n.note', 2)).toBeNull();
    expect(poolHit('/n.note', 'fp')).toBe(preview);
    // Found again on its new page.
    rememberPage('/n.note', 3, 'fp', preview);
    expect([...openCachedNote('/n.note', 6).pages.keys()]).toEqual([3]);
  });

  it('forgetting a page forgets its reading too', () => {
    openCachedNote('/n.note', 3);
    rememberPage('/n.note', 1, 'fp1', preview);
    forgetPages('/n.note', [1]);
    expect(poolHit('/n.note', 'fp1')).toBeNull();
  });

  it('keeps the pool within two readings per page plus a few', () => {
    openCachedNote('/n.note', 2);
    for (let n = 0; n < 40; n += 1) {
      rememberPage('/n.note', n % 2, `fp${n}`, preview);
    }
    expect(cacheState().pool).toBe(24);
    expect(poolHit('/n.note', 'fp39')).toBe(preview);
    expect(poolHit('/n.note', 'fp0')).toBeNull();
  });

  it('pages the plugin created show as written until they are read, for the same page count only', () => {
    rememberWrittenPages('/w.note', 4, [1, 2]);
    expect(openCachedNote('/w.note', 4).written).toEqual([1, 2]);
    rememberPage('/w.note', 1, 'fp', preview);
    expect(openCachedNote('/w.note', 4).written).toEqual([2]);
    expect(openCachedNote('/w.note', 5).written).toEqual([]);
  });

  it('forgets written pages and the outline with them', () => {
    openCachedNote('/n.note', 3);
    rememberPage('/n.note', 1, 'fp1', preview);
    rememberPage('/n.note', 2, 'fp2', preview);
    rememberOutline('/n.note', 3, {items: [], links: []});
    forgetPages('/n.note', [1]);
    expect(cachedPage('/n.note', 1)).toBeNull();
    expect(cachedPage('/n.note', 2)).not.toBeNull();
    expect(cachedOutline('/n.note', 3)).toBeNull();
  });

  it('keeps the outline only for the same page count', () => {
    rememberOutline('/m.note', 4, {items: [], links: []});
    expect(cachedOutline('/m.note', 4)).toEqual({items: [], links: []});
    expect(cachedOutline('/m.note', 5)).toBeNull();
    expect([mayHaveLinks('/m.note'), mayHaveLinks('/other.note')]).toEqual([false, true]);
    rememberLink('/m.note');
    expect(mayHaveLinks('/m.note')).toBe(true);
  });
});

describe('timings log', () => {
  it('is bounded and counts what it drops', () => {
    let clock = 0;
    const log = createPerfLog(2, () => clock);
    clock = 5;
    log.add({stage: 'a', ms: 1});
    log.add({stage: 'b', ms: 2, page: 3});
    log.add({stage: 'c', ms: 3});
    expect(log.entries()).toEqual([
      {atMs: 5, stage: 'a', ms: 1},
      {atMs: 5, stage: 'b', ms: 2, page: 3},
    ]);
    expect(log.droppedCount()).toBe(1);
    log.clear();
    expect(log.entries()).toEqual([]);
    expect(log.droppedCount()).toBe(0);
  });

  it('sums up each stage and counts events', () => {
    const entries = [
      {atMs: 0, stage: 'page.read', ms: 100},
      {atMs: 1, stage: 'page.cacheHit', ms: null},
      {atMs: 2, stage: 'page.read', ms: 300},
      {atMs: 3, stage: 'page.read', ms: 200},
      {atMs: 4, stage: 'pen.recognize', ms: 40},
      {atMs: 5, stage: 'page.cacheHit', ms: null},
    ];
    expect(summarizePerf(entries)).toEqual([
      {stage: 'page.read', count: 3, totalMs: 600, medianMs: 200, maxMs: 300},
      {stage: 'pen.recognize', count: 1, totalMs: 40, medianMs: 40, maxMs: 40},
    ]);
    expect(countEvents(entries)).toEqual({'page.cacheHit': 2});
  });
});

describe('a reading moved to another page number (review-speed §4.2)', () => {
  const base: MarkerPreviewBase = {
    notePath: '/n.note',
    page: 3,
    changes: [],
    toDecide: [],
    markPoints: {},
    textboxes: [],
    insertions: [],
    penEdits: [],
    penStates: {},
  };
  const reading = assembleMarkerPreview(base, {});

  it('takes the new page number into its base', () => {
    expect(relocatePreview(reading, 4)?.base?.page).toBe(4);
    expect(relocatePreview(reading, 3)).toBe(reading);
  });

  it('an empty reading needs nothing; a page with comments or images is read again', () => {
    const empty = {...reading, base: null};
    expect(relocatePreview(empty, 7)).toBe(empty);
    const withNotes = assembleMarkerPreview({...base, notes: [{id: 'c'} as never]}, {});
    expect(relocatePreview(withNotes, 4)).toBeNull();
  });
});

describe('afterWrite (technical-design-page-workspace-fixes.md F5)', () => {
  it('reads the written page at once and only checks the other pages read, nearest first', () => {
    expect(afterWrite([0, 1, 2, 5, 9], [2], 2)).toEqual({
      foreground: [2],
      checks: [
        {page: 1, mode: 'check'},
        {page: 0, mode: 'check'},
        {page: 5, mode: 'check'},
        {page: 9, mode: 'check'},
      ],
    });
  });

  it('reads every written page after Apply All Edits and checks the rest', () => {
    expect(afterWrite([0, 3, 4, 7], [3, 7], 3)).toEqual({foreground: [3, 7], checks: [{page: 4, mode: 'check'}, {page: 0, mode: 'check'}]});
  });

  it('reads a written page not read before', () => {
    expect(afterWrite([1], [4], 4)).toEqual({foreground: [4], checks: [{page: 1, mode: 'check'}]});
  });
});
