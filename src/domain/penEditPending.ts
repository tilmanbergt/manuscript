/**
 * The index kept in memory and written later (technical-design-drawn-numbers-and-index.md §2):
 * the pending entries that cover the moment between a tag's insert and the index write, and the
 * replay of unwritten changes onto a file someone else changed. Pure.
 */
import type {PenEditEntry, PenEditIndex} from './penEditModel';

/** A change of the index, as `changePenEditIndex` takes it. */
export type IndexChange = (index: PenEditIndex) => PenEditIndex;

/** The index with the pending entries it doesn't have yet (by id) added; `added` counts them. */
export function mergePendingEntries(index: PenEditIndex, pending: PenEditEntry[]): {index: PenEditIndex; added: number} {
  const known = new Set(index.entries.map(entry => entry.id));
  const missing = pending.filter(entry => !known.has(entry.id));
  return missing.length === 0 ? {index, added: 0} : {index: {...index, entries: [...index.entries, ...missing]}, added: missing.length};
}

/** The changes not yet written, applied again in order onto the index as it is in the file now. */
export function replayChanges(index: PenEditIndex, changes: IndexChange[]): PenEditIndex {
  return changes.reduce((current, change) => change(current), index);
}

/** The pending list with `entry` in it (replacing one with the same id). */
export function withPending(pending: PenEditEntry[], entry: PenEditEntry): PenEditEntry[] {
  return [...pending.filter(item => item.id !== entry.id), entry];
}
