/**
 * The page sync's decisions for Write Diagnostic Data (technical-design-page-shift-fix.md §3): the
 * newest 100, in memory, kept across card openings like the session's errors.
 */
import type {PageSyncLogEntry} from '../domain/penEditSync';

const LIMIT = 100;
const entries: PageSyncLogEntry[] = [];
let dropped = 0;

export function recordPageSync(entry: PageSyncLogEntry): void {
  entries.push(entry);
  if (entries.length > LIMIT) {
    entries.shift();
    dropped += 1;
  }
}

export function pageSyncLogSnapshot(): {entries: PageSyncLogEntry[]; droppedCount: number} {
  return {entries: [...entries], droppedCount: dropped};
}
