import type {Change} from '../../src/domain/markerTypes';
import {resolvePage} from '../../src/domain/marks/pass2';
import {
  isIgnored,
  leftOutItem,
  parseIgnoredMarks,
  ignoredInNote,
  strokesById,
  unclearItems,
  withIgnored,
} from '../../src/domain/marks/toDecide';
import {at, caret, circle, hand, loop, page, path, sideways, slash, step, strike, textbox, view, type Drawn} from './build';

/**
 * Building To decide (technical-design-mark-dialogue.md §5.2, §13.3 Q5–Q7): from a page's strokes
 * over a textbox, which items are listed - unclear marks on or over the text, never handwriting
 * beside it; strokes the strike family refused close together over one line as one item; one
 * problem, one item. A case draws strokes and expects the items: what they may be, their strokes,
 * the words under them, why.
 */

// "the big red car and more words here": character i starts at x 115 + 18·i; line 200–248.
const A = textbox('the big red car and more words here', {left: 100, top: 200, width: 1000});
const W = textbox('one two three four five six seven eight nine ten eleven twelve thirteen', {left: 100, top: 200, width: 400});
const x = (offset: number) => at(A, offset).x;
const MID = at(A, 0).mid;

type Case = {name: string; strokes: Drawn[]; box?: typeof A; items: Array<{summary: string; strokes: number[]; words?: string; reason?: string}>};

// An accidental touch: a few points within 2 px. A written i-dot: a short tick about 12 px tall.
const speck = (cx: number, cy: number): Drawn => [[{x: cx, y: cy}, {x: cx + 1, y: cy + 1}, {x: cx + 2, y: cy}]];
const iDot = (cx: number, cy: number): Drawn => [[{x: cx, y: cy}, {x: cx + 1, y: cy + 6}, {x: cx + 2, y: cy + 12}]];

// A flat ∧ under the line's end, its tip 18 px above the textbox's bottom (seen on the device, #96).
const FLAT_CARET: Drawn = [path([[x(30) - 50, 282], [x(30), 230], [x(30) + 30, 263], [x(30) + 67, 277]])];

const CASES: Case[] = [
  {
    name: 'a caret without text or circle is one item, not left out (#96)',
    strokes: [FLAT_CARET],
    items: [{summary: 'Insert', strokes: [2], reason: 'Caret without text'}],
  },
  {
    name: 'a caret with an empty circle (its number place) but no text is one item with its circle',
    strokes: [caret('up', {x: x(7) + 9, y: 236}, 44), circle(x(7) + 9, 264, 9)],
    items: [{summary: 'Insert', strokes: [2, 3], reason: 'Caret without text'}],
  },
  {name: 'a flat caret with the punctuation circle below its legs is no item: it is punctuation', strokes: [FLAT_CARET, circle(x(30) - 6, 312, 31, ',')], items: []},
  {name: 'a speck on the text is not listed (review-speed §14)', strokes: [speck(x(5), MID)], items: []},
  {name: 'two specks on the text are not listed', strokes: [speck(x(5), MID), speck(x(20), MID - 10)], items: []},
  {name: 'handwriting beside the text is not listed', strokes: [hand('note', 20, 100), hand('later', 300, 600)], items: []},
  {
    name: 'a handwritten word over the text is one item (§13.3 Q7)',
    strokes: [hand('ok', x(12), 214)],
    items: [{summary: 'Unclear strokes', strokes: [2, 3], words: 'car'}],
  },
  {
    name: 'two scribbles far apart on one line are two items',
    strokes: [strike(x(0) + 2, x(0) + 20, MID), strike(x(25) + 2, x(25) + 20, MID)],
    items: [
      {summary: 'Unclear strokes', strokes: [2], words: 'the', reason: 'too short'},
      {summary: 'Unclear strokes', strokes: [3], words: 'words', reason: 'too short'},
    ],
  },
  {
    name: 'a slash through a space: its reading is offered',
    strokes: [slash(x(19) + 9, MID, 60, 40)],
    items: [{summary: 'One letter', strokes: [2], reason: 'marks one letter'}],
  },
  {
    name: 'a loop without text is one item with its strike (one problem, one item)',
    strokes: [strike(x(12) + 2, x(15) - 2, MID), loop(x(15) + 20, MID)],
    items: [{summary: 'Replace', strokes: [2, 3], words: 'car and', reason: 'without new text'}],
  },
  {
    name: 'a > in the margin that points at no break is listed: it reads as a mark',
    box: W,
    strokes: [sideways('right', {x: W.rect.left - 6, y: W.lines[0].top - 2})],
    items: [{summary: 'Paragraph break', strokes: [2], reason: 'already a paragraph break'}],
  },
  {
    name: 'a caret away from the text is handwriting',
    strokes: [caret('up', {x: 300, y: 900})],
    items: [],
  },
  {
    name: 'a bare step over the text is listed',
    box: W,
    strokes: [step(at(W, 65).x - 9, at(W, 65).mid)],
    items: [{summary: 'Unclear strokes', strokes: [2], reason: 'A swap middle piece (or a step)'}],
  },
];

describe('specks (review-speed §14)', () => {
  const {isSpeck, SPECK_MAX_PX} = require('../../src/domain/marks/toDecide') as typeof import('../../src/domain/marks/toDecide');
  const stroke = (points: Array<{x: number; y: number}> | null, rect = {left: 0, top: 0, right: 5, bottom: 5}) => ({id: 's', numInPage: 1, rect, points, straightLine: false});

  it('an accidental touch is a speck; a written i-dot, a tiny scribble with a long path and a straight line are not', () => {
    expect(isSpeck(stroke(speck(100, 100)[0]))).toBe(true);
    expect(isSpeck(stroke(iDot(100, 100)[0]))).toBe(false);
    const scribble = [0, 5, 0, 5, 0, 5, 0].map((dx, index) => ({x: 100 + dx, y: 100 + (index % 2) * 5}));
    expect(isSpeck(stroke(scribble))).toBe(false);
    expect(isSpeck({...stroke(null), straightLine: true})).toBe(false);
  });

  it('without points, the host rect decides: the measured accidental dot (5 × 5) is a speck, the i-dot (7 × 16) is not', () => {
    expect(isSpeck(stroke(null, {left: 556, top: 1143, right: 561, bottom: 1148}))).toBe(true);
    expect(isSpeck(stroke(null, {left: 819, top: 1247, right: 826, bottom: 1263}))).toBe(false);
    expect(SPECK_MAX_PX).toBeLessThan(8);
  });

  it('a written i-dot on the text is still listed', () => {
    const strokes = page(iDot(x(5), MID - 6)).map(item => ({...item, numInPage: item.numInPage + 1, stroke: item.stroke && {...item.stroke, numInPage: item.numInPage + 1}}));
    const views = [view(A)];
    expect(unclearItems(resolvePage(strokes, views).refused, strokesById(strokes), views)).toHaveLength(1);
  });
});

describe('To decide from a page', () => {
  it.each(CASES.map(item => [item.name, item] as const))('%s', (_name, item) => {
    const box = item.box ?? A;
    const strokes = page(...item.strokes).map(stroke => ({...stroke, numInPage: stroke.numInPage + 1, stroke: stroke.stroke && {...stroke.stroke, numInPage: stroke.numInPage + 1}}));
    const views = [view(box)];
    const result = resolvePage(strokes, views);
    const items = unclearItems(result.refused, strokesById(strokes), views);
    expect(items.map(entry => ({summary: entry.summary, strokes: entry.strokeNums}))).toEqual(
      item.items.map(expected => ({summary: expected.summary, strokes: expected.strokes})),
    );
    item.items.forEach((expected, index) => {
      if (expected.words !== undefined) {
        expect(items[index].words).toBe(expected.words);
      }
      if (expected.reason) {
        expect(items[index].reason).toContain(expected.reason);
      }
      expect(items[index].kind).toBe('unclear');
      expect(items[index].ignore?.hash).toMatch(/^[0-9a-z]+$/);
    });
  });

  it('hides strokes a change took along', () => {
    const strokes = page(strike(x(0) + 2, x(0) + 20, MID));
    const views = [view(A)];
    expect(unclearItems(resolvePage(strokes, views).refused, strokesById(strokes), views, new Set([1]))).toEqual([]);
  });
});

describe('a change left out (§13.3 Q5)', () => {
  const TEXT = 'the big red car';
  const change = (penEditId?: string): Change => ({
    id: 'op',
    kind: 'closeUp',
    uuid: 'tb1',
    numInPage: 1,
    lineIndex: 0,
    range: {kind: 'replace', start: 11, end: 12, replacementText: '', joins: true},
    strokes: [4],
    ...(penEditId ? {owner: {penEditId, number: 3}} : {}),
  });
  const points = {4: [100, 240, 140, 250, 180, 240]};

  it('a linked one: place open at its place', () => {
    expect(leftOutItem(change('pe-3'), 'Another change at its gap.', points, TEXT)).toMatchObject({
      kind: 'placeOpen',
      penEditId: 'pe-3',
      number: 3,
      guess: {uuid: 'tb1', start: 11, end: 11},
      rect: {left: 100, top: 240, right: 180, bottom: 250},
    });
  });

  it('a plain one: unclear, its strokes removable', () => {
    expect(leftOutItem(change(), 'Another change at its gap.', points, TEXT)).toMatchObject({
      kind: 'unclear',
      summary: 'Close up',
      reason: 'Another change at its gap.',
      removableNums: [4],
      strokes: [points[4]],
    });
  });
});

describe('Ignore remembers an item per note (§5.4, copies design §2)', () => {
  const key = {rect: {left: 100, top: 200, right: 160, bottom: 240}, hash: 'abc'};

  it('knows it again within 4 px, with the same strokes', () => {
    expect(isIgnored({rect: {left: 103, top: 197, right: 164, bottom: 236}, hash: 'abc'}, [key])).toBe(true);
    expect(isIgnored({rect: {left: 105, top: 200, right: 160, bottom: 240}, hash: 'abc'}, [key])).toBe(false);
    expect(isIgnored({...key, hash: 'abd'}, [key])).toBe(false);
  });

  it('stores under note and page, reads per note, and reads what it wrote', () => {
    const other = {...key, hash: 'xyz'};
    const file = withIgnored(withIgnored(withIgnored(parseIgnoredMarks(null), '/a.note', 2, key), '/a.note', 5, other), '/b.note', 0, key);
    const read = parseIgnoredMarks(JSON.stringify(file));
    expect(ignoredInNote(read, '/a.note')).toEqual([key, other]);
    expect(ignoredInNote(read, '/b.note')).toEqual([key]);
    expect(ignoredInNote(read, '/c.note')).toEqual([]);
    expect(parseIgnoredMarks('not json')).toEqual({version: 1, notes: {}});
  });

  it('an item ignored on p.4 stays ignored when its page is now p.5', () => {
    const file = withIgnored(parseIgnoredMarks(null), '/a.note', 3, key);
    // The same strokes read on the page after: same rect, same hash.
    expect(isIgnored({...key}, ignoredInNote(file, '/a.note'))).toBe(true);
  });
});

describe('what To decide offers (§5.3)', () => {
  const {decideOptions, decideView} = require('../../src/domain/marks/decide') as typeof import('../../src/domain/marks/decide');
  const TEXT = 'the big red car and more words here';

  it('an unclear slash through a space offers the slash at its nearest letter, with why', () => {
    const strokes = page(slash(x(19) + 9, MID, 60, 40));
    const views = [view(A)];
    const [item] = unclearItems(resolvePage(strokes, views).refused, strokesById(strokes), views);
    const [option] = decideOptions(item.readings, views, new Map([['s1', 1]]));
    expect(option).toMatchObject({label: 'One letter', reason: expect.stringContaining('one letter'), at: {start: 18, end: 19}, text: TEXT});
    expect(option.change?.range).toEqual({kind: 'delete', start: 18, end: 19});
  });

  it('shows a place with its edges moved, and the text as it will read', () => {
    const place = {uuid: 'tb1', numInPage: 1, lineIndex: 0, start: 4, end: 7};
    expect(decideView(TEXT, place, null, 'small')).toMatchObject({start: 4, end: 7, result: 'the small red car and more words …'});
    expect(decideView(TEXT, place, [0, 4], '').edges.map(edge => edge.label)).toEqual(['Start', 'End']);
    expect(decideView(TEXT, {...place, end: 4}, [1], 'X')).toMatchObject({start: 5, end: 5, edges: [{label: 'Place'}]});
  });
});
