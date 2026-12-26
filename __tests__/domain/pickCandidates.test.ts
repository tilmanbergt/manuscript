import type {Change} from '../../src/domain/markerTypes';
import {pickCandidates, pickKey, pickResult} from '../../src/domain/marks/pickCandidates';
import type {MarkStroke} from '../../src/domain/marks/markStroke';
import {readDeclared} from '../../src/domain/marks/pass1';
import type {Reading} from '../../src/domain/marks/reading';
import {path, rectOf} from '../marks/build';
import type {ToDecideItem} from '../../src/domain/marks/toDecide';
import {lineHit} from '../../src/domain/pageView/pageFrame';

/**
 * Pick a mark (technical-design-pick-mark-in-review.md §2): which marks on a page "?" text can be
 * linked to from the Review, and the text as it will read.
 */

const TEXT = 'In spring the water rises quickly and floods the meadow.';
const START = TEXT.indexOf('quickly');

function change(id: string, extra: Partial<Change>): Change {
  return {id, kind: 'delete', uuid: 'tb1', numInPage: 4, lineIndex: 0, range: {kind: 'delete', start: START, end: START + 7}, strokes: [11], ...extra} as Change;
}

const rect = {left: 0, top: 0, right: 10, bottom: 10};
function drawn(corners: Array<[number, number]>): Reading {
  const points = path(corners);
  const stroke: MarkStroke = {id: 's', numInPage: 21, rect: rectOf(points), points, straightLine: false};
  return readDeclared([stroke]).readings[0];
}
/** A V as pass 1 reads it: a caret. */
const caret = () => drawn([[100, 100], [120, 140], [140, 100]]);
/** A plain mark that takes no text, as pass 1 would offer for a close-up arc. */
const plain = (): Reading => ({...caret(), kind: 'closeUp'});
function unclear(key: string, readings: Reading[], at: boolean): ToDecideItem {
  return {
    kind: 'unclear',
    key,
    summary: 'Caret',
    reason: 'why',
    rect,
    strokes: [],
    words: '',
    readings,
    guess: null,
    strokeNums: [21, 22],
    options: readings.map(item => ({label: item.kind, reason: null, at: at ? {uuid: 'tb1', numInPage: 4, lineIndex: 0, start: 5, end: 5, mode: 'betweenWords' as const} : null, text: TEXT, change: null})),
  };
}

const page = (changes: Change[], toDecide: ToDecideItem[] = []) => ({changes, toDecide, pageText: {textboxes: [{uuid: 'tb1', text: TEXT}]}});

describe('pickCandidates', () => {
  it('offers a deletion no text owns as a replacement, with its strokes and place', () => {
    expect(pickCandidates(page([change('d1', {})]))).toEqual([
      {
        target: {kind: 'change', opId: 'd1'},
        strokeNums: [11],
        kind: 'replacement',
        place: {uuid: 'tb1', numInPage: 4, lineIndex: 0, start: START, end: START + 7},
        text: TEXT,
      },
    ]);
  });

  it('leaves out linked changes, other kinds and deletions without strokes or text', () => {
    const others = [
      change('owned', {owner: {penEditId: 'pe', number: 2}}),
      change('swap', {kind: 'swap'}),
      change('close', {kind: 'closeUp'}),
      change('punct', {kind: 'punct'}),
      change('space', {kind: 'space'}),
      change('none', {strokes: []}),
      change('gone', {uuid: 'tb9'}),
    ];
    expect(pickCandidates(page(others))).toEqual([]);
  });

  it('offers an unclear mark by its first reading that takes text and has a place', () => {
    const [candidate] = pickCandidates(page([], [unclear('u1', [plain(), caret()], true)]));
    expect(candidate).toMatchObject({target: {kind: 'decide', key: 'u1'}, strokeNums: [21, 22], kind: 'insertion', place: {start: 5}});
    expect(pickKey(candidate.target)).toBe('u1');
  });

  it('leaves out unclear marks without such a reading or without a place, and other To decide items', () => {
    const noMark = {...unclear('n', [], true), kind: 'noMark' as const};
    expect(pickCandidates(page([], [unclear('u1', [plain()], true), unclear('u2', [caret()], false), noMark]))).toEqual([]);
  });

  it('lists deletions before unclear marks', () => {
    const keys = pickCandidates(page([change('d1', {})], [unclear('u1', [caret()], true)])).map(item => pickKey(item.target));
    expect(keys).toEqual(['d1', 'u1']);
  });
});

describe('pickResult', () => {
  it('puts the new text in place of the struck words', () => {
    const candidate = pickCandidates(page([change('d1', {})]))[0];
    expect(pickResult(candidate, 'without warning')).toEqual({before: '… spring the water rises ', removed: 'quickly', inserted: 'without warning', after: ' and floods the meadow.'});
  });

  it('gives an insertion between words a space on each side, and none inside a word', () => {
    const at = {uuid: 'tb1', numInPage: 4, lineIndex: 0, start: 3, end: 3};
    expect(pickResult({place: {...at, mode: 'betweenWords'}, text: 'In spring'}, 'early').inserted).toBe('early ');
    expect(pickResult({place: {...at, start: 6, end: 6, mode: 'inWord'}, text: 'In spring'}, 'ii').inserted).toBe('ii');
  });

  it('shortens long text around the place', () => {
    const result = pickResult({place: {uuid: 'tb1', numInPage: 4, lineIndex: 0, start: START, end: START + 7}, text: TEXT}, 'new', 6);
    expect(result.before).toBe('…rises ');
    expect(result.after).toBe(' and f…');
  });
});

describe('lineHit while picking', () => {
  const lines = [{top: 0, bottom: 30, opIds: ['a', 'b']}];
  it('takes the first change of the line, or the first one that can be picked', () => {
    expect(lineHit(lines, 10)).toBe('a');
    expect(lineHit(lines, 10, new Set(['b']))).toBe('b');
    expect(lineHit(lines, 10, new Set(['c']))).toBeNull();
  });
});
