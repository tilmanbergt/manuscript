import {
  applyPageSync,
  isEmptyPageSync,
  pageSyncLogEntry,
  planPageSync,
  syncQuestions,
  type PageBadge,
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
const badgesOf = (ids: string[]): PageBadge[] => ids.map(id => ({tagId: id, rect: null}));

function read(current: PenEditIndex, page: number, ids: string[], notePath = NOTE): PenEditIndex {
  const plan = planPageSync(current, notePath, page, badgesOf(ids));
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
    expect(isEmptyPageSync(planPageSync(start, NOTE, 2, badgesOf(['user', 'applied'])))).toBe(true);
  });

  it('leaves entries of other notes alone, and takes a badge found in another note', () => {
    const start = index(entry('a', 0, {notePath: OTHER}), entry('b', 0, {notePath: OTHER}));
    const after = read(start, 0, ['b']);
    expect(byId(after, 'a')).toEqual(expect.objectContaining({notePath: OTHER, state: 'active'}));
    expect(byId(after, 'b')).toEqual(expect.objectContaining({notePath: NOTE, page: 0}));
  });

  it('an unchanged page plans nothing', () => {
    const start = index(entry('a', 2));
    expect(isEmptyPageSync(planPageSync(start, NOTE, 2, badgesOf(['a'])))).toBe(true);
  });

  it('logs with 1-based pages', () => {
    const start = index(entry('a', 3, {state: 'lost'}), entry('b', 4));
    const plan = planPageSync(start, NOTE, 4, badgesOf(['a']));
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

describe('copies (technical-design-copies-and-insert-here.md §1.3)', () => {
  const box = (left: number, top: number) => ({left, top, right: left + 40, bottom: top + 40});
  const A = box(100, 300);
  const B = box(100, 900);
  const tagged = (id: string, page: number, at = A, overrides: Partial<PenEditEntry> = {}) =>
    entry(id, page, {iconRect: at, recognition: {status: 'done', text: 'new words', error: null, ms: 5}, correctedText: 'fixed', ...overrides});

  it('the same text twice on its page: the second badge is a copy with the same text', () => {
    const start = index(tagged('a', 2));
    const plan = planPageSync(start, NOTE, 2, [{tagId: 'a', rect: A}, {tagId: 'a', rect: B}]);
    expect(plan.copied).toEqual([{id: 'a-c1', from: 'a', at: B}]);
    const after = applyPageSync(start, plan, NOTE, 2, NOW);
    expect(byId(after, 'a').page).toBe(2);
    expect(byId(after, 'a-c1')).toEqual(
      expect.objectContaining({copyOf: 'a', page: 2, at: B, state: 'active', number: 1, correctedText: 'fixed', recognition: expect.objectContaining({text: 'new words'})}),
    );
  });

  it('a copy on another page: asked first; still on its page -> copy, gone -> moved', () => {
    const start = index(tagged('a', 2));
    const badges = [{tagId: 'a', rect: A}];
    expect(syncQuestions(start, NOTE, 5, badges)).toEqual([{id: 'a', tagId: 'a', notePath: NOTE, page: 2, anchor: A}]);
    const copied = applyPageSync(start, planPageSync(start, NOTE, 5, badges, {a: 'copy'}), NOTE, 5, NOW);
    expect([byId(copied, 'a').page, byId(copied, 'a-c1').page]).toEqual([2, 5]);
    const moved = applyPageSync(start, planPageSync(start, NOTE, 5, badges, {a: 'moved'}), NOTE, 5, NOW);
    expect(byId(moved, 'a').page).toBe(5);
    expect(moved.entries).toHaveLength(1);
  });

  it('original and copy stay put when their pages are read in turn', () => {
    let current = index(tagged('a', 2));
    current = applyPageSync(current, planPageSync(current, NOTE, 5, [{tagId: 'a', rect: A}], {a: 'copy'}), NOTE, 5, NOW);
    for (const page of [2, 5, 2, 5]) {
      const plan = planPageSync(current, NOTE, page, [{tagId: 'a', rect: A}]);
      expect(isEmptyPageSync(plan)).toBe(true);
      expect(syncQuestions(current, NOTE, page, [{tagId: 'a', rect: A}])).toEqual([]);
    }
    expect([byId(current, 'a').page, byId(current, 'a-c1').page]).toEqual([2, 5]);
  });

  it('a badge moved on its page keeps its entry and remembers the place', () => {
    const plan = planPageSync(index(tagged('a', 2)), NOTE, 2, [{tagId: 'a', rect: B}]);
    expect(plan).toEqual(expect.objectContaining({moved: [{id: 'a', at: B}], copied: [], lost: []}));
  });

  it('two occurrences on a page: an erased one makes its own entry lost', () => {
    const start = index(tagged('a', 2), tagged('a-c1', 2, A, {copyOf: 'a', at: B}));
    expect(planPageSync(start, NOTE, 2, [{tagId: 'a', rect: B}]).lost).toEqual(['a']);
    expect(planPageSync(start, NOTE, 2, [{tagId: 'a', rect: A}]).lost).toEqual(['a-c1']);
  });

  it('a page copied before its original: both pages end with one entry each', () => {
    // p.3 holds the original; the copy is inserted before it, so the copy is now p.3 and the
    // original p.4.
    let current = index(tagged('a', 2));
    current = applyPageSync(current, planPageSync(current, NOTE, 2, [{tagId: 'a', rect: A}]), NOTE, 2, NOW);
    current = applyPageSync(current, planPageSync(current, NOTE, 3, [{tagId: 'a', rect: A}], {a: 'copy'}), NOTE, 3, NOW);
    expect(current.entries.map(item => [item.id, item.page]).sort()).toEqual([['a', 2], ['a-c1', 3]]);
  });

  it("never copies at a user's drop or an applied text on the page", () => {
    const start = index(tagged('a', 2, A, {state: 'applied'}));
    expect(isEmptyPageSync(planPageSync(start, NOTE, 2, [{tagId: 'a', rect: A}]))).toBe(true);
  });

  it('copies of a copy number on from the original', () => {
    const start = index(tagged('a', 2), tagged('a-c1', 3, A, {copyOf: 'a'}));
    const plan = planPageSync(start, NOTE, 2, [{tagId: 'a', rect: A}, {tagId: 'a', rect: B}], {'a-c1': 'copy'});
    expect(plan.copied.map(item => item.id)).toEqual(['a-c2']);
  });

  it('logs copies', () => {
    const plan = planPageSync(index(tagged('a', 2)), NOTE, 2, [{tagId: 'a', rect: A}, {tagId: 'a', rect: B}]);
    expect(pageSyncLogEntry(plan, 2, NOW).copied).toEqual([{id: 'a-c1', from: 'a'}]);
  });
});

describe('one occurrence of a tag on a page (§1.5)', () => {
  const {occurrenceItems} = require('../../src/domain/penEditOccurrence') as typeof import('../../src/domain/penEditOccurrence');
  const r = (left: number, top: number) => ({left, top, right: left + 30, bottom: top + 30});
  const items = [
    {item: 'badge A', tagId: 'a', role: 'snippet' as const, rect: r(100, 100)},
    {item: 'stroke A', tagId: 'a', role: 'stroke' as const, rect: r(150, 100)},
    {item: 'badge B', tagId: 'a', role: 'snippet' as const, rect: r(100, 800)},
    {item: 'stroke B', tagId: 'a', role: 'stroke' as const, rect: r(150, 800)},
    {item: 'other', tagId: 'b', role: 'stroke' as const, rect: r(150, 100)},
  ];

  it('each element goes to the badge nearest to it; the entry takes the badge nearest its anchor', () => {
    expect(occurrenceItems(items, 'a', r(100, 100))).toEqual(['badge A', 'stroke A']);
    expect(occurrenceItems(items, 'a', r(110, 790))).toEqual(['badge B', 'stroke B']);
  });

  it('with one badge, every element of the tag', () => {
    expect(occurrenceItems(items.slice(0, 2).concat(items[3]), 'a', r(0, 0))).toEqual(['badge A', 'stroke A', 'stroke B']);
  });
});

describe('housekeeping keeps an original folder while a copy uses it', () => {
  const {penEditFoldersInUse} = require('../../src/domain/housekeeping') as typeof import('../../src/domain/housekeeping');
  it('lists the copies’ originals', () => {
    expect([...penEditFoldersInUse(index(entry('b', 1), entry('a-c1', 2, {copyOf: 'a'})))].sort()).toEqual(['a', 'a-c1', 'b']);
  });
});

describe('page sync with a page read older than the entry', () => {
  // The Manuscript card read the page while a tag was being written: the read has no badge yet,
  // but the entry was stored before the sync's plan (diagnostic 2026-12-03, edit #10).
  const READ_AT = '2026-12-03T13:38:10.000Z';

  it('never marks an entry lost that was created after the page was read', () => {
    const start = index(entry('new', 4, {createdAt: '2026-12-03T13:38:13.776Z'}));
    expect(planPageSync(start, NOTE, 4, [], {}, READ_AT).lost).toEqual([]);
  });

  it('still marks an older entry without its badge lost', () => {
    const start = index(entry('old', 4, {createdAt: '2026-12-03T13:30:00.000Z'}));
    expect(planPageSync(start, NOTE, 4, [], {}, READ_AT).lost).toEqual(['old']);
  });

  it('marks it lost without a read time, as before', () => {
    const start = index(entry('new', 4, {createdAt: '2026-12-03T13:38:13.776Z'}));
    expect(planPageSync(start, NOTE, 4, []).lost).toEqual(['new']);
  });
});
