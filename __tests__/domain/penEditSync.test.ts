import {
  applyPageSync,
  isEmptyPageSync,
  pageSyncLogEntry,
  planPageSync,
} from '../../src/domain/penEditSync';
import {
  parsePenEditIndex,
  serializePenEditIndex,
  WAITING_RECOGNITION,
  type PenEditEntry,
  type PenEditIndex,
} from '../../src/domain/penEditModel';

const NOTE = '/storage/emulated/0/Note/Coach.note';
const OTHER = '/storage/emulated/0/Note/Other.note';
const NOW = '2026-11-30T10:00:00.000Z';

const entry = (id: string, page: number, overrides: Partial<PenEditEntry> = {}): PenEditEntry => ({
  id,
  kind: 'replacement',
  notePath: NOTE,
  page,
  number: 1,
  createdAt: '2026-11-26T08:00:00.000Z',
  rect: {left: 0, top: 0, right: 1, bottom: 1},
  strokeRects: [],
  iconRect: {left: 0, top: 0, right: 1, bottom: 1},
  strokesTagged: true,
  mark: null,
  hasPicture: true,
  recognition: WAITING_RECOGNITION,
  correctedText: null,
  state: 'active',
  doneAt: null,
  awaitingMark: null,
  edges: null,
  ...overrides,
});

const index = (...entries: PenEditEntry[]): PenEditIndex => ({version: 1, entries});

/** Reads a page: plans and applies the sync, as `loadPenEditContext` does. */
function read(current: PenEditIndex, page: number, ids: string[], notePath = NOTE): PenEditIndex {
  const plan = planPageSync(current, notePath, page, new Set(ids));
  return isEmptyPageSync(plan) ? current : applyPageSync(current, plan, notePath, page, NOW);
}

const byId = (current: PenEditIndex, id: string) => current.entries.find(item => item.id === id)!;
const FOUR = ['a', 'b', 'c', 'd'];

describe('page sync after a page was inserted before tagged texts', () => {
  // Four texts tagged on page index 3 (p.4); a blank page is inserted before it, so their badges
  // are on index 4 (p.5) now.
  const tagged = index(...FOUR.map(id => entry(id, 3)));

  it('blank page read first: the texts are lost, then found on the next page (the reported case)', () => {
    const afterBlank = read(tagged, 3, []);
    expect(FOUR.map(id => byId(afterBlank, id).state)).toEqual(['lost', 'lost', 'lost', 'lost']);
    expect(byId(afterBlank, 'a').lostAt).toBe(NOW);
    const afterPage = read(afterBlank, 4, FOUR);
    expect(FOUR.map(id => byId(afterPage, id))).toEqual(
      FOUR.map(id => expect.objectContaining({id, state: 'active', page: 4})),
    );
  });

  it('shifted page read first: the texts move, the blank page changes nothing', () => {
    const afterPage = read(tagged, 4, FOUR);
    expect(FOUR.map(id => byId(afterPage, id).page)).toEqual([4, 4, 4, 4]);
    const afterBlank = read(afterPage, 3, []);
    expect(afterBlank).toBe(afterPage);
  });

  it('texts dropped by an older sync come back when their badges are found', () => {
    const droppedBySync = index(
      ...FOUR.map(id => entry(id, 3, {state: 'dropped', doneAt: '2026-11-30T06:15:00.000Z'})),
    );
    const after = read(droppedBySync, 4, FOUR);
    expect(FOUR.map(id => byId(after, id))).toEqual(
      FOUR.map(() => expect.objectContaining({state: 'active', page: 4, doneAt: null})),
    );
  });
});

describe('page sync', () => {
  it('a page deleted before: the texts follow to the page before', () => {
    const after = read(read(index(entry('a', 5)), 5, []), 4, ['a']);
    expect(byId(after, 'a')).toEqual(expect.objectContaining({state: 'active', page: 4}));
  });

  it('two pages swapped: both texts end on their new pages, whatever is read first', () => {
    const start = index(entry('a', 1), entry('b', 2));
    const after = read(read(start, 1, ['b']), 2, ['a']);
    expect([byId(after, 'a').page, byId(after, 'b').page]).toEqual([2, 1]);
    expect([byId(after, 'a').state, byId(after, 'b').state]).toEqual(['active', 'active']);
  });

  it('an erased badge makes the text lost; the badge back (undo) makes it active again', () => {
    const erased = read(index(entry('a', 2)), 2, []);
    expect(byId(erased, 'a').state).toBe('lost');
    const back = read(erased, 2, ['a']);
    expect(byId(back, 'a')).toEqual(expect.objectContaining({state: 'active'}));
    expect(byId(back, 'a').lostAt).toBeUndefined();
  });

  it('a lost text stays lost while other pages are read', () => {
    const erased = read(index(entry('a', 2)), 2, []);
    expect(read(erased, 0, [])).toBe(erased);
  });

  it("never brings back a user's drop or an applied text", () => {
    const start = index(
      entry('user', 2, {state: 'dropped', dropReason: 'user'}),
      entry('applied', 2, {state: 'applied'}),
    );
    expect(isEmptyPageSync(planPageSync(start, NOTE, 2, new Set(['user', 'applied'])))).toBe(true);
  });

  it('leaves entries of other notes alone, and takes a badge found in another note', () => {
    const start = index(entry('a', 0, {notePath: OTHER}), entry('b', 0, {notePath: OTHER}));
    const after = read(start, 0, ['b']);
    expect(byId(after, 'a')).toEqual(expect.objectContaining({notePath: OTHER, state: 'active'}));
    expect(byId(after, 'b')).toEqual(expect.objectContaining({notePath: NOTE, page: 0}));
  });

  it('an unchanged page plans nothing', () => {
    const start = index(entry('a', 2));
    expect(isEmptyPageSync(planPageSync(start, NOTE, 2, new Set(['a'])))).toBe(true);
  });

  it('logs with 1-based pages', () => {
    const start = index(entry('a', 3, {state: 'lost'}), entry('b', 4));
    const plan = planPageSync(start, NOTE, 4, new Set(['a']));
    expect(pageSyncLogEntry(plan, 4, NOW)).toEqual({
      at: NOW,
      page: 5,
      lost: ['b'],
      found: [{id: 'a', fromPage: 4, fromState: 'lost', fromNote: false}],
    });
  });
});

describe('lost and dropReason in the stored index', () => {
  it('reads older entries without them, and keeps them through a round trip', () => {
    const old = JSON.stringify({version: 1, entries: [{...entry('a', 0), lostAt: undefined, dropReason: undefined}]});
    const parsed = parsePenEditIndex(old).index.entries[0];
    expect(parsed.state).toBe('active');
    expect(parsed.lostAt).toBeUndefined();
    expect(parsed.dropReason).toBeUndefined();
    const stored = index(
      entry('lost', 1, {state: 'lost', lostAt: NOW}),
      entry('dropped', 1, {state: 'dropped', dropReason: 'user'}),
    );
    const back = parsePenEditIndex(serializePenEditIndex(stored)).index;
    expect(byId(back, 'lost')).toEqual(expect.objectContaining({state: 'lost', lostAt: NOW}));
    expect(byId(back, 'dropped')).toEqual(expect.objectContaining({dropReason: 'user'}));
  });
});
