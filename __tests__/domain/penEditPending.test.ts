import type {PenEditEntry, PenEditIndex} from '../../src/domain/penEditModel';
import {mergePendingEntries, replayChanges, withPending} from '../../src/domain/penEditPending';

const entry = (id: string, number: number | null = null) => ({id, number}) as unknown as PenEditEntry;
const index = (...entries: PenEditEntry[]): PenEditIndex => ({version: 1, entries}) as unknown as PenEditIndex;

describe('pending entries', () => {
  it('adds only the pending entries the index lacks', () => {
    const merged = mergePendingEntries(index(entry('a')), [entry('a', 5), entry('b')]);
    expect(merged.added).toBe(1);
    expect(merged.index.entries.map(item => [item.id, item.number])).toEqual([
      ['a', null],
      ['b', null],
    ]);
  });

  it('leaves the index as it is when nothing is missing', () => {
    const start = index(entry('a'));
    expect(mergePendingEntries(start, [entry('a')]).index).toBe(start);
  });

  it('keeps one pending entry per id, the newest', () => {
    expect(withPending([entry('a', 1), entry('b')], entry('a', 2)).map(item => [item.id, item.number])).toEqual([
      ['b', null],
      ['a', 2],
    ]);
  });

  it('applies the unwritten changes again, in order, onto the file as it is now', () => {
    const add = (id: string) => (current: PenEditIndex) => ({...current, entries: [...current.entries, entry(id)]});
    const replayed = replayChanges(index(entry('outside')), [add('x'), add('y')]);
    expect(replayed.entries.map(item => item.id)).toEqual(['outside', 'x', 'y']);
  });
});
