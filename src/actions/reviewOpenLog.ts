/**
 * For Write Diagnostic Data (`calmTagging.review`, technical-design-review-fresh-on-open.md §4.1):
 * the last card opens - where the current page came from, how long the first list took, the
 * plugin's host job running then, the new paragraphs placed from the index - and the last page
 * reads with the host job running at their start and end. Ids only, no text.
 */

const KEPT = 12;

export type OpenRecord = {
  at: string;
  page: number;
  /** cache: shown as remembered; patched: remembered plus new paragraphs; read: read now. */
  currentFrom: 'cache' | 'patched' | 'read';
  noteInfoMs: number;
  firstListMs?: number;
  hostJob: string | null;
  hostJobMs: number | null;
  hostQueued: number;
  /** Page → ids of the new paragraphs placed from the index. */
  patched: Record<number, string[]>;
  /** Page → what its check found for them: kept (still listed) or not. */
  checked?: Record<number, {kept: string[]; gone: string[]}>;
};

export type ReadRecord = {
  at: string;
  page: number;
  ms: number;
  kind: string;
  hostJobAtStart: string | null;
  hostJobMsAtStart: number | null;
  hostQueued: number;
  hostJobAtEnd: string | null;
};

const opens: OpenRecord[] = [];
const reads: ReadRecord[] = [];

function keep<T>(list: T[], item: T): T {
  list.push(item);
  if (list.length > KEPT) {
    list.splice(0, list.length - KEPT);
  }
  return item;
}

/** Notes a card open; the returned record is completed as the open goes on. */
export function noteOpen(record: OpenRecord): OpenRecord {
  return keep(opens, record);
}

export function noteRead(record: ReadRecord): void {
  keep(reads, record);
}

export function reviewOpenSnapshot(): Record<string, unknown> {
  return {opens: opens.map(item => ({...item})), reads: reads.map(item => ({...item}))};
}
