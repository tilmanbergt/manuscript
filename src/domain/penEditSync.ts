/**
 * Brings the pen-edit index in line with one page as it is now
 * (technical-design-page-shift-fix.md §2.2).
 *
 * A page is identified by its number, and page numbers change when pages are inserted, deleted or
 * moved. What stays with the content is the badge (`snippet` element) with the entry's id in its
 * `userData`. So the badge is the truth and the stored page only a hint: an entry whose badge is
 * missing from its stored page becomes `lost` (not dropped), and any entry whose badge is found on
 * a page belongs to that page.
 *
 * Pure: the index, the page and the ids of the badges on it come in; the plan goes out.
 */
import {updatePenEdit, type PenEditEntry, type PenEditIndex, type PenEditState} from './penEditModel';

export type PageSyncPlan = {
  /** Active entries of this page whose badge is not on it. */
  lost: string[];
  /** Entries whose badge is on this page: moved here, or back from `lost` or an older sync's drop. */
  found: Array<{id: string; fromPage: number; fromState: PenEditState; fromNote: boolean}>;
};

/**
 * Whether an entry whose badge is on a page becomes active there. Never an applied entry (its text
 * is in the paragraph already) and never one the user dropped. Entries dropped without a reason
 * were dropped by an older build's page sync: a user's Drop removes the badge from the page, so a
 * badge still there means the drop wasn't the user's.
 */
function canBeFound(entry: PenEditEntry): boolean {
  return (
    entry.state === 'active' ||
    entry.state === 'lost' ||
    (entry.state === 'dropped' && !entry.dropReason)
  );
}

export function planPageSync(
  index: PenEditIndex,
  notePath: string,
  page: number,
  idsOnPage: ReadonlySet<string>,
): PageSyncPlan {
  const lost: string[] = [];
  const found: PageSyncPlan['found'] = [];
  for (const entry of index.entries) {
    if (idsOnPage.has(entry.id)) {
      const elsewhere = entry.notePath !== notePath || entry.page !== page;
      if (canBeFound(entry) && (entry.state !== 'active' || elsewhere)) {
        found.push({
          id: entry.id,
          fromPage: entry.page,
          fromState: entry.state,
          fromNote: entry.notePath !== notePath,
        });
      }
    } else if (entry.state === 'active' && entry.notePath === notePath && entry.page === page) {
      lost.push(entry.id);
    }
  }
  return {lost, found};
}

export function isEmptyPageSync(plan: PageSyncPlan): boolean {
  return plan.lost.length === 0 && plan.found.length === 0;
}

/** The index with the plan applied; `now` is the ISO time written as `lostAt`. */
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
  for (const {id} of plan.found) {
    next = updatePenEdit(next, id, ({lostAt: _lostAt, dropReason: _dropReason, ...entry}) => ({
      ...entry,
      notePath,
      page,
      state: 'active',
      doneAt: null,
    }));
  }
  return next;
}

/** One line of the sync log in Report a problem; pages 1-based as in the UI. */
export type PageSyncLogEntry = {
  at: string;
  page: number;
  lost: string[];
  found: Array<{id: string; fromPage: number; fromState: PenEditState; fromNote: boolean}>;
};

export function pageSyncLogEntry(plan: PageSyncPlan, page: number, at: string): PageSyncLogEntry {
  return {
    at,
    page: page + 1,
    lost: [...plan.lost],
    found: plan.found.map(item => ({...item, fromPage: item.fromPage + 1})),
  };
}
