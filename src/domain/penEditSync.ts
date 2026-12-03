/**
 * Brings the pen-edit index in line with one page as it is now
 * (technical-design-page-shift-fix.md §2.2, technical-design-copies-and-insert-here.md §1.3).
 *
 * A page is identified by its number, and page numbers change when pages are inserted, deleted or
 * moved. What stays with the content is the badge (`snippet` element) with the tag's id in its
 * `userData`. So the badge is the truth and the stored page only a hint: an entry whose badge is
 * missing from its stored page becomes `lost` (not dropped), and any entry whose badge is found on
 * a page belongs to that page.
 *
 * Lasso copy, page copy and note copy keep `userData`, so one tag can be on the page more than once
 * and on several pages: each badge is an **occurrence**. The original and its copies are the
 * candidates for every badge of their tag; badges and candidates are paired one to one, nearest
 * first, in this order:
 * 0. a user's Drop or an applied entry of this page at the badge: decided, nothing changes;
 * 1. an active candidate of this page (it may have moved on the page);
 * 2. a lost candidate, or one an older build's sync dropped: found here;
 * 3. an active candidate on another page or note: moved here, or - when its badge is still where
 *    it was (`answers`, read by the caller before the plan) - copied: a new copy entry here;
 * 4. any badge left: a new copy of the tag.
 * Active entries of this page left without a badge are lost - unless the entry is newer than the
 * page read (`readAt`): a tag stored while the page was being read has its badge written after the
 * read, so the read can't tell (technical-design-ink-timing-probe.md §3).
 *
 * Pure: the index, the page, its badges and the answers come in; the plan goes out.
 */
import {
  badgeAnchor,
  nextCopyId,
  newCopyEntry,
  tagId,
  updatePenEdit,
  upsertPenEdit,
  type PenEditEntry,
  type PenEditIndex,
  type PenEditState,
} from './penEditModel';
import type {Rect} from './textboxModel';

/** A badge on the page: its tag's id and where it is (null when the host gave no rect). */
export type PageBadge = {tagId: string; rect: Rect | null};

/** Whether a candidate on another page still has its badge there: copied, or moved here. */
export type CopyAnswer = 'copy' | 'moved';

/** An active entry recorded elsewhere whose tag is on this page: is its own badge still there? */
export type SyncQuestion = {id: string; tagId: string; notePath: string; page: number; anchor: Rect};

export type PageSyncPlan = {
  /** Active entries of this page whose badge is not on it. */
  lost: string[];
  /** Entries whose badge is on this page: moved here, or back from `lost` or an older sync's drop. */
  found: Array<{id: string; fromPage: number; fromState: PenEditState; fromNote: boolean; at: Rect | null}>;
  /** New copies: their id, the entry they copy, and their badge's place. */
  copied: Array<{id: string; from: string; at: Rect | null}>;
  /** Entries of this page whose badge moved on the page: where it is now. */
  moved: Array<{id: string; at: Rect}>;
};

/** How far apart a badge and a stored place may be and still be the same place (page pixels). */
export const SAME_PLACE_PX = 12;

function centre(rect: Rect): {x: number; y: number} {
  return {x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2};
}

/** Distance between two places; 0 when either is unknown (it can't tell them apart). */
export function placeDistance(a: Rect | null, b: Rect | null): number {
  if (!a || !b) {
    return 0;
  }
  const p = centre(a);
  const q = centre(b);
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/**
 * Whether an entry whose badge is on a page becomes active there. Never an applied entry (its text
 * is in the paragraph already) and never one the user dropped. Entries dropped without a reason
 * were dropped by an older build's page sync: a user's Drop removes the badge from the page, so a
 * badge still there means the drop wasn't the user's.
 */
function canBeFound(entry: PenEditEntry): boolean {
  return entry.state === 'lost' || (entry.state === 'dropped' && !entry.dropReason);
}

function isDecided(entry: PenEditEntry): boolean {
  return entry.state === 'applied' || (entry.state === 'dropped' && entry.dropReason === 'user');
}

/** Pairs badges and entries one to one, nearest first; returns the pairs and what is left. */
function pairNearest(
  badges: number[],
  entries: PenEditEntry[],
  rects: Array<Rect | null>,
  maxDistance = Infinity,
): Array<{badge: number; entry: PenEditEntry; distance: number}> {
  const pairs: Array<{badge: number; entry: PenEditEntry; distance: number}> = [];
  for (const badge of badges) {
    for (const entry of entries) {
      const distance = placeDistance(rects[badge], badgeAnchor(entry));
      if (distance <= maxDistance) {
        pairs.push({badge, entry, distance});
      }
    }
  }
  pairs.sort((a, b) => a.distance - b.distance || a.badge - b.badge || (a.entry.id < b.entry.id ? -1 : 1));
  const usedBadges = new Set<number>();
  const usedEntries = new Set<string>();
  const chosen: typeof pairs = [];
  for (const pair of pairs) {
    if (usedBadges.has(pair.badge) || usedEntries.has(pair.entry.id)) {
      continue;
    }
    usedBadges.add(pair.badge);
    usedEntries.add(pair.entry.id);
    chosen.push(pair);
  }
  return chosen;
}

type TagMatch = {
  plan: PageSyncPlan;
  questions: SyncQuestion[];
  /** Ids of the entries of this page that kept or got a badge. */
  kept: Set<string>;
};

/** Steps 0–4 for every tag on the page. `answers`: null while only the questions are collected. */
function matchPage(
  index: PenEditIndex,
  notePath: string,
  page: number,
  badges: PageBadge[],
  answers: Readonly<Record<string, CopyAnswer>> | null,
  readAt: string | null = null,
): TagMatch {
  const plan: PageSyncPlan = {lost: [], found: [], copied: [], moved: []};
  const questions: SyncQuestion[] = [];
  const kept = new Set<string>();
  const newIds = new Set<string>();
  const rects = badges.map(badge => badge.rect);
  const here = (entry: PenEditEntry) => entry.notePath === notePath && entry.page === page;
  const tags = [...new Set(badges.map(badge => badge.tagId))];

  for (const tag of tags) {
    const candidates = index.entries.filter(entry => tagId(entry) === tag);
    let left = badges.map((badge, position) => (badge.tagId === tag ? position : -1)).filter(position => position >= 0);
    const take = (pairs: Array<{badge: number}>) => {
      const taken = new Set(pairs.map(pair => pair.badge));
      left = left.filter(badge => !taken.has(badge));
    };

    // 0. A decision of the user's (Drop, Apply) at this badge on this page: nothing changes.
    take(pairNearest(left, candidates.filter(entry => isDecided(entry) && here(entry)), rects, SAME_PLACE_PX));

    // 1. The occurrence of this page, possibly moved on it.
    const onPage = pairNearest(left, candidates.filter(entry => entry.state === 'active' && here(entry)), rects);
    onPage.forEach(({badge, entry, distance}) => {
      kept.add(entry.id);
      const rect = rects[badge];
      if (rect && distance > SAME_PLACE_PX) {
        plan.moved.push({id: entry.id, at: rect});
      }
    });
    take(onPage);

    // 2. Lost, or dropped by an older build's sync: found here.
    const back = pairNearest(left, candidates.filter(canBeFound), rects);
    back.forEach(({badge, entry}) => {
      kept.add(entry.id);
      plan.found.push({
        id: entry.id,
        fromPage: entry.page,
        fromState: entry.state,
        fromNote: entry.notePath !== notePath,
        at: rects[badge],
      });
    });
    take(back);

    // 3. Active on another page or note: moved here, or still there and copied.
    const elsewhere = candidates.filter(entry => entry.state === 'active' && !here(entry));
    if (left.length > 0 && elsewhere.length > 0) {
      if (answers === null) {
        elsewhere.forEach(entry =>
          questions.push({id: entry.id, tagId: tag, notePath: entry.notePath, page: entry.page, anchor: badgeAnchor(entry)}),
        );
      } else {
        // A candidate without an answer (the index changed meanwhile) counts as moved.
        const movable = elsewhere.filter(entry => (answers[entry.id] ?? 'moved') === 'moved');
        const moved = pairNearest(left, movable, rects);
        moved.forEach(({badge, entry}) => {
          kept.add(entry.id);
          plan.found.push({
            id: entry.id,
            fromPage: entry.page,
            fromState: entry.state,
            fromNote: entry.notePath !== notePath,
            at: rects[badge],
          });
        });
        take(moved);
      }
    }

    // 4. Every badge left is a copy, of the entry nearest to it (the original when it is known).
    if (answers !== null) {
      for (const badge of left) {
        const original = candidates.find(entry => entry.id === tag);
        const from =
          original ??
          [...candidates].sort((a, b) => placeDistance(rects[badge], badgeAnchor(a)) - placeDistance(rects[badge], badgeAnchor(b)))[0];
        if (!from) {
          continue;
        }
        const id = nextCopyId(index, tag, newIds);
        newIds.add(id);
        kept.add(id);
        plan.copied.push({id, from: from.id, at: rects[badge]});
      }
    }
  }

  const readTime = readAt === null ? NaN : Date.parse(readAt);
  const newerThanRead = (entry: PenEditEntry) => Number.isFinite(readTime) && Date.parse(entry.createdAt) > readTime;
  for (const entry of index.entries) {
    if (entry.state === 'active' && here(entry) && !kept.has(entry.id) && !newerThanRead(entry)) {
      plan.lost.push(entry.id);
    }
  }
  return {plan, questions, kept};
}

/**
 * The active entries recorded on another page or note whose tag is on this page with a badge no
 * entry of this page takes: the caller reads their recorded page to answer moved or copied.
 */
export function syncQuestions(index: PenEditIndex, notePath: string, page: number, badges: PageBadge[]): SyncQuestion[] {
  return matchPage(index, notePath, page, badges, null).questions;
}

/** `readAt`: the ISO time the page's elements were read; entries created after it are never lost. */
export function planPageSync(
  index: PenEditIndex,
  notePath: string,
  page: number,
  badges: PageBadge[],
  answers: Readonly<Record<string, CopyAnswer>> = {},
  readAt: string | null = null,
): PageSyncPlan {
  return matchPage(index, notePath, page, badges, answers, readAt).plan;
}

export function isEmptyPageSync(plan: PageSyncPlan): boolean {
  return plan.lost.length === 0 && plan.found.length === 0 && plan.copied.length === 0 && plan.moved.length === 0;
}

/** The index with the plan applied; `now` is the ISO time written as `lostAt` and on new copies. */
export function applyPageSync(
  index: PenEditIndex,
  plan: PageSyncPlan,
  notePath: string,
  page: number,
  now: string,
): PenEditIndex {
  let next = index;
  for (const id of plan.lost) {
    next = updatePenEdit(next, id, entry => ({...entry, state: 'lost', lostAt: now}));
  }
  for (const {id, at} of plan.found) {
    next = updatePenEdit(next, id, ({lostAt: _lostAt, dropReason: _dropReason, ...entry}) => ({
      ...entry,
      notePath,
      page,
      state: 'active',
      doneAt: null,
      ...(at && placeDistance(at, badgeAnchor(entry)) > SAME_PLACE_PX ? {at} : {}),
    }));
  }
  for (const {id, at} of plan.moved) {
    next = updatePenEdit(next, id, entry => ({...entry, at}));
  }
  for (const {id, from, at} of plan.copied) {
    const source = next.entries.find(entry => entry.id === from);
    if (source) {
      next = upsertPenEdit(next, newCopyEntry(source, {id, notePath, page, at, now}));
    }
  }
  return next;
}

/** One line of the sync log in Write Diagnostic Data; pages 1-based as in the UI. */
export type PageSyncLogEntry = {
  at: string;
  page: number;
  lost: string[];
  found: Array<{id: string; fromPage: number; fromState: PenEditState; fromNote: boolean}>;
  copied?: Array<{id: string; from: string}>;
};

export function pageSyncLogEntry(plan: PageSyncPlan, page: number, at: string): PageSyncLogEntry {
  return {
    at,
    page: page + 1,
    lost: [...plan.lost],
    found: plan.found.map(({at: _at, ...item}) => ({...item, fromPage: item.fromPage + 1})),
    ...(plan.copied.length > 0 ? {copied: plan.copied.map(({id, from}) => ({id, from}))} : {}),
  };
}
