/**
 * One navigation for both Review modes (technical-design-page-review.md §6): ‹ Change › steps
 * through the changes and To decide items of the read pages in reading order (by page, then by
 * place on the page); notes are not stepped through. An unread page on the way is read first.
 * ‹ Page › in the List makes the new page's first item current. Pure.
 */

export type NavList = 'change' | 'decide' | 'note';

export type NavItem = {list: NavList; key: string; page: number; /** Its place on the page, top to bottom. */ y: number};

export type NavStep = {kind: 'item'; item: NavItem} | {kind: 'read'; page: number} | null;

function byPlace(a: NavItem, b: NavItem): number {
  return a.page - b.page || a.y - b.y;
}

/** The items ‹ Change › steps through, in order. */
export function steppable(items: NavItem[]): NavItem[] {
  return items.filter(item => item.list !== 'note').sort(byPlace);
}

/**
 * The next (or previous) item from `current` (or from the start of `page` when there is none):
 * the item, a page to read first when an unread page lies before it, or null at the end.
 */
export function nextItem(
  items: NavItem[],
  current: {list: NavList; key: string} | null,
  page: number,
  direction: 1 | -1,
  unread: number[],
): NavStep {
  const ordered = steppable(items);
  const at = current ? ordered.findIndex(item => item.list === current.list && item.key === current.key) : -1;
  let candidate: NavItem | undefined;
  let from = page;
  if (at >= 0) {
    candidate = ordered[at + direction];
    from = ordered[at].page;
  } else if (direction === 1) {
    candidate = ordered.find(item => item.page >= page);
  } else {
    candidate = [...ordered].reverse().find(item => item.page < page);
  }
  // An unread page between here and the next item (or beyond, when there is none) is read first.
  const lower = direction === 1 ? (at >= 0 ? from + 1 : page) : candidate ? candidate.page + 1 : -Infinity;
  const upper = direction === 1 ? (candidate ? candidate.page - 1 : Infinity) : from - 1;
  const between = unread.filter(number => number >= lower && number <= upper).sort((a, b) => (a - b) * direction);
  if (between.length > 0) {
    return {kind: 'read', page: between[0]};
  }
  return candidate ? {kind: 'item', item: candidate} : null;
}

/** The first item of a page for the List: its first change, else To decide item, else note. */
export function firstItemOfPage(items: NavItem[], page: number): NavItem | null {
  const onPage = items.filter(item => item.page === page);
  for (const list of ['change', 'decide', 'note'] as NavList[]) {
    const first = onPage.filter(item => item.list === list).sort(byPlace)[0];
    if (first) {
      return first;
    }
  }
  return null;
}

/** The next page with ready changes after `page`, or null. */
export function nextPageWithChanges(items: NavItem[], page: number): number | null {
  const pages = items.filter(item => item.list === 'change' && item.page > page).map(item => item.page);
  return pages.length > 0 ? Math.min(...pages) : null;
}

/** A change as the navigation needs it: its paragraph and where in its text it starts. */
export type NavChange = {key: string; page: number; textboxUuid: string; textStart: number};

/**
 * The items of the read pages with their place on the page (page pixels): a change by its
 * paragraph's place and how far into the paragraph it starts, a new paragraph below the one it
 * follows; a To decide item and a note by their own rect.
 */
export function navItemsOf(
  changes: NavChange[],
  toDecide: Array<{key: string; page: number; rect: {top: number} | null}>,
  notes: Array<{key: string; page: number; rect: {top: number}}>,
  paragraphOf: (page: number, uuid: string) => {top: number; bottom: number; length: number} | null,
): NavItem[] {
  const items: NavItem[] = [];
  changes.forEach((change, index) => {
    const paragraph = paragraphOf(change.page, change.textboxUuid);
    const y = paragraph
      ? paragraph.top + (paragraph.length > 0 ? Math.min(1, change.textStart / paragraph.length) : 0) * (paragraph.bottom - paragraph.top)
      : index;
    items.push({list: 'change', key: change.key, page: change.page, y});
  });
  toDecide.forEach(item => items.push({list: 'decide', key: item.key, page: item.page, y: item.rect?.top ?? Number.MAX_SAFE_INTEGER}));
  notes.forEach(note => items.push({list: 'note', key: note.key, page: note.page, y: note.rect.top}));
  return items;
}
