/**
 * The page sync's decisions for Write Diagnostic Data (technical-design-page-shift-fix.md §3): the
 * newest 100, in memory, kept across card openings like the session's errors.
 */
import {boundedLog} from '../domain/boundedLog';
import type {PageSyncLogEntry} from '../domain/penEditSync';

const log = boundedLog<PageSyncLogEntry>(100, 'newest');

export function recordPageSync(entry: PageSyncLogEntry): void {
  log.add(entry);
}

export function pageSyncLogSnapshot(): {entries: PageSyncLogEntry[]; droppedCount: number} {
  return {entries: log.entries(), droppedCount: log.droppedCount()};
}
