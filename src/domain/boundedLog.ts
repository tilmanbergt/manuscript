/**
 * A bounded list of log entries in memory, the base of the plugin's diagnostic logs. `keep: 'first'`
 * keeps the first `size` entries and counts the rest (the start of a run is the telling part);
 * `keep: 'newest'` keeps the newest `size` and counts the ones pushed out (a session's latest
 * errors). Nothing is written to disk from here. Pure.
 */

export type BoundedLog<T> = {
  add: (entry: T) => void;
  /** Oldest first; a copy. */
  entries: () => T[];
  /** How many entries were not kept, or pushed out, since the last clear. */
  droppedCount: () => number;
  clear: () => void;
};

export function boundedLog<T>(size: number, keep: 'first' | 'newest'): BoundedLog<T> {
  let list: T[] = [];
  let dropped = 0;
  return {
    add(entry) {
      if (keep === 'first') {
        if (list.length >= size) {
          dropped += 1;
          return;
        }
        list.push(entry);
        return;
      }
      list.push(entry);
      if (list.length > size) {
        list.shift();
        dropped += 1;
      }
    },
    entries: () => [...list],
    droppedCount: () => dropped,
    clear() {
      list = [];
      dropped = 0;
    },
  };
}
