import type {
  EditMarkerApplyPlan,
  EditMarkerPreview,
  ReviewChange,
} from './markerTypes';
import type {ToDecideItem} from './marks/toDecide';
import {assembleMarkerPreview} from './marks/assemble';
import {changeLabel} from './marks/kinds';
import type {NoteRow} from './notes/noteRows';

/**
 * The Manuscript card across the whole note (technical-design-manuscript.md §4.2): which pages are
 * read, and their changes as one list. A page is read when the card opens (the current one), when
 * its chip is tapped, or with "Read n pages"; the rest show "?" until then. Pure.
 */

export type PageReview =
  | {state: 'unread'}
  | {state: 'reading'}
  | {state: 'read'; preview: EditMarkerPreview}
  | {state: 'failed'; message: string};

/** One change in the card's list, with the page it is on. */
export type ManuscriptEntry = {
  key: string;
  page: number;
  change: ReviewChange;
};

/** One item of To decide in the card's list, with the page it is on. */
export type DecideEntry = {key: string; page: number; item: ToDecideItem};

/** A comment or image in the card's Notes tab (technical-design-comments-images.md §5.2). */
export type NoteEntry = {key: string; page: number; row: NoteRow};

export type ManuscriptView = {
  entries: ManuscriptEntry[];
  toDecide: DecideEntry[];
  /** The comments and images of every read page. */
  notes: NoteEntry[];
  /** The ready changes of every read page, page by page. */
  plans: EditMarkerApplyPlan[];
  readyCount: number;
  pendingCount: number;
  fontWarning: string | null;
};

export const entryKey = (page: number, operationId: string) => `${page}:${operationId}`;

/** Every read page's changes in page order, and what applies. */
export function combinePages(pages: Record<number, PageReview>): ManuscriptView {
  const view: ManuscriptView = {
    entries: [],
    toDecide: [],
    notes: [],
    plans: [],
    readyCount: 0,
    pendingCount: 0,
    fontWarning: null,
  };
  for (const page of Object.keys(pages).map(Number).sort((a, b) => a - b)) {
    const review = pages[page];
    if (review.state !== 'read') {
      continue;
    }
    const {preview} = review;
    preview.changes.forEach(change => {
      view.entries.push({key: entryKey(page, change.id), page, change});
    });
    preview.toDecide.forEach(item => {
      view.toDecide.push({key: `${page}:${item.key}`, page, item});
    });
    (preview.base?.notes ?? []).forEach(row => {
      view.notes.push({key: `${page}:note:${row.id}`, page, row});
    });
    if (preview.applyPlan && preview.canApply) {
      view.plans.push(preview.applyPlan);
      view.readyCount += preview.applyPlan.changes.length;
    }
    view.pendingCount += preview.pendingCount;
    view.fontWarning = view.fontWarning ?? preview.fontWarning;
  }
  return view;
}

/** Pages not read yet (or whose read failed), in order. */
export function unreadPages(pageCount: number, pages: Record<number, PageReview>): number[] {
  return Array.from({length: pageCount}, (_, page) => page).filter(page => {
    const state = pages[page]?.state ?? 'unread';
    return state === 'unread' || state === 'failed';
  });
}

/** Pages read so far, in order. */
export function readPages(pages: Record<number, PageReview>): number[] {
  return Object.keys(pages)
    .map(Number)
    .filter(page => pages[page].state === 'read')
    .sort((a, b) => a - b);
}

/**
 * The order pages read before are checked in when the card opens (technical-design-manuscript-cache.md
 * §4): the current page first, then the others nearest first (the earlier page on a tie).
 */
export function checkOrder(current: number, pages: number[]): number[] {
  return [...new Set(pages)].sort((a, b) => {
    const distance = Math.abs(a - current) - Math.abs(b - current);
    return distance !== 0 ? distance : a - b;
  });
}

/**
 * A reading of a page that moved (technical-design-review-speed.md §4.2), for its new page number:
 * the apply plan takes its page from the base, so the preview is assembled again. A page with
 * comments or images is not moved this way (their rows carry their page and paragraph); null then,
 * and the page is read again.
 */
export function relocatePreview(preview: EditMarkerPreview, page: number): EditMarkerPreview | null {
  const base = preview.base;
  if (!base || base.page === page) {
    return preview;
  }
  if ((base.notes ?? []).length > 0) {
    return null;
  }
  const moved = {...base, page, ...(base.paragraphs ? {paragraphs: base.paragraphs.map(item => ({...item, page}))} : {})};
  return {...assembleMarkerPreview(moved, base.penStates, preview.fontWarning), pageText: preview.pageText};
}

/** What a change being written took off a page: `applied`, all that was ready there; else these texts and strokes. */
export type GoneMarks = 'applied' | Array<{penEditId?: string; markerNums?: number[]}>;

/**
 * A page's reading while a change of it is written (technical-design-note-model.md §6.3): the text as it
 * is now, without the marks the change takes off. What stays of them is only shown: the page is
 * read again before they can be changed. `shown`: the reading as the user saw it.
 */
export function previewWhileSaving(
  read: EditMarkerPreview,
  shown: EditMarkerPreview,
  pageText: EditMarkerPreview['pageText'],
  gone: GoneMarks,
): EditMarkerPreview {
  const {base} = read;
  if (!base) {
    return {...read, pageText};
  }
  const stays = keptBy(gone);
  const listed = new Set(shown.toDecide.map(item => item.key));
  const applied = gone === 'applied';
  return {
    ...read,
    pageText,
    base: {
      ...base,
      changes: applied ? [] : base.changes.filter(change => stays(change.owner?.penEditId, change.strokes)),
      insertions: applied ? [] : base.insertions.filter(item => stays(item.penEditId)),
      penEdits: applied ? [] : base.penEdits.filter(item => stays(item.id)),
      toDecide: base.toDecide.filter(item => listed.has(item.key) && stays(item.penEditId, item.removableNums)),
      ...(base.notes ? {notes: base.notes.filter(row => stays(row.id))} : {}),
    },
  };
}

function keptBy(gone: GoneMarks): (penEditId?: string, strokes?: number[]) => boolean {
  const items = gone === 'applied' ? [] : gone;
  const ids = new Set(items.map(item => item.penEditId));
  const nums = new Set(items.flatMap(item => item.markerNums ?? []));
  return (penEditId, strokes = []) =>
    penEditId === undefined ? strokes.length === 0 || !strokes.every(num => nums.has(num)) : !ids.has(penEditId);
}

/** A page for the card's background queue: checked again (shown from the cache) or probed (not read). */
export type CheckItem = {page: number; mode: 'check' | 'probe'};

/**
 * The background queue when the card opens (technical-design-review-speed.md §3.2, §5): every page
 * but the one read in the foreground, nearest to the current page first; pages shown from the cache
 * are checked, the others probed. Pages the plugin created (`written`, shown as done) are probed
 * first. The current page is checked first when it is shown from the cache.
 */
export function openingQueue(
  current: number,
  pageCount: number,
  cached: number[],
  foreground: number | null,
  written: number[] = [],
): CheckItem[] {
  const known = new Set(cached);
  const first = new Set(written);
  const pages = checkOrder(
    current,
    Array.from({length: pageCount}, (_, page) => page),
  ).filter(page => page !== foreground);
  const items = pages.map(page => ({page, mode: known.has(page) ? ('check' as const) : ('probe' as const)}));
  return [...items.filter(item => first.has(item.page)), ...items.filter(item => !first.has(item.page))];
}

/** True when two reads of a page show different lists (changes or marks needing attention). */
export function listChanged(before: PageReview | undefined, after: EditMarkerPreview): boolean {
  if (before?.state !== 'read') {
    return true;
  }
  const keys = (preview: EditMarkerPreview) =>
    JSON.stringify([
      preview.changes.map(change => [change.kind, changeLabel(change)]),
      Object.entries(preview.results).map(([uuid, result]) => [uuid, result.segments]),
      (preview.newParagraphs ?? []).map(draft => [draft.opId, draft.segments]),
      preview.toDecide.map(item => [item.kind, item.reason]),
      (preview.base?.notes ?? []).map(row => [row.id, row.kind, row.at?.uuid ?? null]),
    ]);
  return keys(before.preview) !== keys(after);
}
