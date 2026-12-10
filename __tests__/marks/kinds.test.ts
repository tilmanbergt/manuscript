// The catalogue of kinds of change (src/domain/marks/kinds): every kind has a name, a margin sign
// and a way to be resolved, and each kind resolves a plain change, a pen change waiting and ready,
// and its left-out case.
import type {Change, ChangeKind, PenTextState, ReviewChange} from '../../src/domain/markerTypes';
import {KINDS, changeLabel} from '../../src/domain/marks/kinds';
import {closeUpConflicts, resolveCloseUp} from '../../src/domain/marks/kinds/closeUp';
import type {KindContext} from '../../src/domain/marks/kinds/common';
import {resolveInsert} from '../../src/domain/marks/kinds/insert';
import {resolvePunct} from '../../src/domain/marks/kinds/punct';
import {resolveSpace} from '../../src/domain/marks/kinds/space';
import {resolveSplit} from '../../src/domain/marks/kinds/split';
import {resolveTextRange} from '../../src/domain/marks/kinds/textRange';
import {punctuationAtGap} from '../../src/domain/marks/place/closeUp';
import {SPLIT_SIGN} from '../../src/domain/paragraphMarks';

const TEXT = 'the big red car';

const change = (kind: ChangeKind, start: number, end: number, extra: Partial<Change> = {}): ReviewChange => ({
  id: kind,
  kind,
  uuid: 'tb',
  numInPage: 1,
  lineIndex: 0,
  range: {kind: kind === 'delete' ? 'delete' : 'replace', start, end},
  strokes: [3],
  textStart: start,
  ...extra,
});

const context = (start: number, end: number, penStates: Record<string, PenTextState> = {}, row?: KindContext['row']): KindContext => ({
  original: TEXT,
  start,
  end,
  penStates,
  row,
});

const ready = (text: string): PenTextState => ({status: 'done', text, correctedText: null, edges: null});
const owner = {penEditId: 'pe', number: 2};

describe('the catalogue', () => {
  const kinds: ChangeKind[] = ['delete', 'replace', 'insert', 'newParagraph', 'split', 'space', 'punct', 'closeUp', 'swap', 'join'];

  it('has a name and a sign for every kind, and resolves each inside a textbox but swaps, joins and new paragraphs', () => {
    expect(Object.keys(KINDS).sort()).toEqual([...kinds].sort());
    kinds.forEach(kind => {
      expect(changeLabel(change(kind, 0, 0)).length).toBeGreaterThan(0);
      expect(KINDS[kind].sign(change(kind, 0, 0))).toBeDefined();
    });
    expect(kinds.filter(kind => !KINDS[kind].resolve)).toEqual(['newParagraph', 'swap', 'join']);
  });

  it('shows the number of tagged text in the margin, whatever its kind', () => {
    expect(KINDS.delete.sign(change('delete', 4, 7, {owner}))).toEqual({type: 'number', label: '2'});
    expect(KINDS.delete.sign(change('delete', 4, 7))).toEqual({type: 'shape', shape: 'strike'});
  });
});

describe('delete and replace', () => {
  it('removes a plain range at once', () => {
    const resolved = resolveTextRange(change('delete', 4, 7), context(4, 8));
    expect(resolved).toMatchObject({state: 'ready', applied: {kind: 'delete', start: 4, end: 8}});
  });

  it('waits for the pen text with a placeholder, then puts it in', () => {
    const replace = change('replace', 4, 7, {owner});
    expect(resolveTextRange(replace, context(4, 7))).toMatchObject({
      state: 'waiting',
      change: {penStatus: 'recognizing'},
      shown: {replacementText: '‹replacement 2 being recognized…›', pending: true},
    });
    expect(resolveTextRange(replace, context(4, 7, {pe: ready('small')}))).toMatchObject({
      state: 'ready',
      applied: {kind: 'replace', start: 4, end: 7, replacementText: 'small'},
    });
  });
});

describe('insert, split and space', () => {
  it('puts tagged text in at the caret with the spaces it needs', () => {
    const insert = change('insert', 7, 7, {owner, insertMode: 'betweenWords'});
    expect(resolveInsert(insert, context(7, 7)).state).toBe('waiting');
    expect(resolveInsert(insert, context(7, 7, {pe: ready('very')}))).toMatchObject({state: 'ready', applied: {replacementText: ' very'}});
  });

  it('puts a split sign and a space at their places', () => {
    expect(resolveSplit(change('split', 8, 8), context(8, 8))).toMatchObject({state: 'ready', applied: {replacementText: SPLIT_SIGN}});
    expect(resolveSpace(change('space', 8, 8), context(8, 8))).toMatchObject({state: 'ready', applied: {replacementText: ' '}});
  });
});

describe('punctuation and close-up', () => {
  const punct = (char: ',' | null) =>
    change('punct', 7, 7, {punct: {offset: 7, mode: 'betweenWords', char, source: char ? 'own' : 'none', tie: false}});

  it('puts the mark read in, waits for a pick, and leaves out a place it cannot go', () => {
    expect(resolvePunct(punct(','), context(7, 7))).toMatchObject({state: 'ready', applied: {replacementText: ','}});
    expect(resolvePunct(punct(null), context(7, 7)).state).toBe('waiting');
    const inWord = change('punct', 5, 5, {punct: {offset: 5, mode: 'inWord', char: ',', source: 'own', tie: false}});
    expect(resolvePunct(inWord, context(5, 5)).state).toBe('leftOut');
  });

  it('closes the gap, and yields to another change at it', () => {
    const closeUp = change('closeUp', 7, 8, {closeUp: {gapStart: 7, gapEnd: 8, punct: punctuationAtGap(TEXT, 7, 8), removePunct: false}});
    expect(resolveCloseUp(closeUp, context(7, 8))).toMatchObject({state: 'ready', applied: {start: 7, end: 8, replacementText: '', joins: true}});
    expect(closeUpConflicts([closeUp, change('delete', 4, 7)]).get('closeUp')).toContain('Another change');
    expect([...closeUpConflicts([closeUp, change('space', 8, 8)]).keys()]).toEqual(['closeUp', 'space']);
  });
});
