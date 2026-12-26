import type {NoteScan} from '../domain/exportClassification';
import type {EditMarkerPreview} from '../domain/markerTypes';

/**
 * What the Manuscript card read, kept in memory while the plugin's JS runs
 * (technical-design-manuscript-cache.md §3, technical-design-review-speed.md §4): per note, each
 * page's fingerprint, what was read for each fingerprint (the pool), the Outline's last scan, and
 * the pages the plugin created. The pool survives a change of the page count: a page that only
 * moved keeps its fingerprint and is found again wherever it is now. What is shown from here is
 * checked again before anything is written (`markerApply.ts`, `outlineApply.ts` read their pages
 * fresh).
 */

type PoolEntry = {preview: EditMarkerPreview; readAt: number};

type CachedNote = {
  pageCount: number;
  /** Page number → fingerprint, valid for this page count. */
  pages: Map<number, string>;
  /** Fingerprint → what was read. */
  pool: Map<string, PoolEntry>;
  outline: NoteScan | null;
  /** Pages the plugin created, not read since (technical-design-review-speed.md §5). */
  written: Set<number>;
};

/** The pool keeps at most this many readings per note beyond two per page. */
const POOL_SPARE = 20;

const notes = new Map<string, CachedNote>();

/** Whether a note holds links of ours, as far as known: they are looked after only where there are some. */
const linked = new Map<string, boolean>();

function emptyNote(pageCount: number): CachedNote {
  return {pageCount, pages: new Map(), pool: new Map(), outline: null, written: new Set()};
}

export type OpenedNote = {
  /** Pages shown from the cache (page → preview), in page order. */
  pages: Map<number, EditMarkerPreview>;
  /** The page count changed since the note was cached: pages are found again by their fingerprint. */
  shifted: boolean;
  /** Pages the plugin created and nobody read since: shown as done, checked first. */
  written: number[];
};

/**
 * The note as cached. A different page count means pages were inserted, deleted or moved: the page
 * numbers, the Outline and the written pages are forgotten, the pool is kept.
 */
export function openCachedNote(notePath: string, pageCount: number): OpenedNote {
  const note = notes.get(notePath);
  if (!note) {
    notes.set(notePath, emptyNote(pageCount));
    return {pages: new Map(), shifted: false, written: []};
  }
  if (note.pageCount !== pageCount) {
    note.pageCount = pageCount;
    note.pages.clear();
    note.outline = null;
    note.written.clear();
    return {pages: new Map(), shifted: true, written: []};
  }
  const pages = new Map<number, EditMarkerPreview>();
  [...note.pages]
    .sort(([a], [b]) => a - b)
    .forEach(([page, fingerprint]) => {
      const cached = note.pool.get(fingerprint);
      if (cached) {
        pages.set(page, cached.preview);
      }
    });
  return {pages, shifted: false, written: [...note.written].filter(page => !pages.has(page)).sort((a, b) => a - b)};
}

/** What was read for this page number, with its fingerprint. */
export function cachedPage(notePath: string, page: number): {fingerprint: string; preview: EditMarkerPreview} | null {
  const note = notes.get(notePath);
  const fingerprint = note?.pages.get(page);
  const cached = fingerprint ? note?.pool.get(fingerprint) : undefined;
  return fingerprint && cached ? {fingerprint, preview: cached.preview} : null;
}

/** What was read for a page with this fingerprint, on whatever page it was then. */
export function poolHit(notePath: string, fingerprint: string): EditMarkerPreview | null {
  return notes.get(notePath)?.pool.get(fingerprint)?.preview ?? null;
}

export function rememberPage(
  notePath: string,
  page: number,
  fingerprint: string,
  preview: EditMarkerPreview,
): void {
  const note = notes.get(notePath);
  if (!note) {
    return;
  }
  note.pages.set(page, fingerprint);
  note.written.delete(page);
  note.pool.delete(fingerprint);
  note.pool.set(fingerprint, {preview, readAt: Date.now()});
  // Oldest first in a Map's order: the oldest readings go beyond the limit.
  const limit = 2 * note.pageCount + POOL_SPARE;
  const inUse = new Set(note.pages.values());
  for (const key of note.pool.keys()) {
    if (note.pool.size <= limit) {
      break;
    }
    if (!inUse.has(key)) {
      note.pool.delete(key);
    }
  }
}

/**
 * Forgets pages (all of the note's when `pages` is left out) and what was read for them, and the
 * Outline scan with them: after an apply, a drop or an ignore, their old reading must not come back.
 */
export function forgetPages(notePath: string, pages?: number[]): void {
  const note = notes.get(notePath);
  if (!note) {
    return;
  }
  const gone = pages ?? [...note.pages.keys()];
  gone.forEach(page => {
    const fingerprint = note.pages.get(page);
    if (fingerprint) {
      note.pool.delete(fingerprint);
    }
    note.pages.delete(page);
  });
  if (!pages) {
    note.pool.clear();
  }
  note.outline = null;
}

/**
 * Pages the plugin created (import, new pages of an Outline apply or Clean up, the aside area's
 * new page): only textboxes it wrote, so nothing to review. Shown as done when the card opens with
 * the same page count, and checked first (technical-design-review-speed.md §5).
 */
export function rememberWrittenPages(notePath: string, pageCount: number, pages: number[]): void {
  let note = notes.get(notePath);
  if (!note || note.pageCount !== pageCount) {
    const pool = note?.pool ?? new Map<string, PoolEntry>();
    note = {...emptyNote(pageCount), pool};
    notes.set(notePath, note);
  }
  const known = note;
  pages.forEach(page => {
    known.pages.delete(page);
    known.written.add(page);
  });
  known.outline = null;
}

export function cachedOutline(notePath: string, pageCount: number): NoteScan | null {
  const note = notes.get(notePath);
  return note && note.pageCount === pageCount ? note.outline : null;
}

export function rememberOutline(notePath: string, pageCount: number, scan: NoteScan): void {
  const outline: NoteScan = {items: scan.items, links: scan.links};
  linked.set(notePath, outline.links.length > 0);
  const note = notes.get(notePath);
  if (note && note.pageCount === pageCount) {
    note.outline = outline;
  } else {
    notes.set(notePath, {...emptyNote(pageCount), pool: note?.pool ?? new Map(), outline});
  }
}

/** A link of ours was put into the note. */
export function rememberLink(notePath: string): void {
  linked.set(notePath, true);
}

/** Whether the note may hold links of ours: yes until a scan found none. */
export function mayHaveLinks(notePath: string): boolean {
  return linked.get(notePath) ?? true;
}

export function forgetOutline(notePath: string): void {
  const note = notes.get(notePath);
  if (note) {
    note.outline = null;
  }
}

/** For the timings file: what is cached right now. */
export function cacheState(): {notes: number; pages: number; pool: number; outlines: number} {
  let pages = 0;
  let pool = 0;
  let outlines = 0;
  notes.forEach(note => {
    pages += note.pages.size;
    pool += note.pool.size;
    outlines += note.outline ? 1 : 0;
  });
  return {notes: notes.size, pages, pool, outlines};
}

/** Tests only. */
export function clearCacheForTests(): void {
  notes.clear();
  linked.clear();
}
