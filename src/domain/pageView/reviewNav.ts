/**
 * One navigation for both Review modes (technical-design-page-review.md §6, §18): ‹ Page › turns
 * every page, ‹ Edits › goes to the previous or next page with changes or To decide items, reading
 * an unread page on the way first. In the List the new page's first item becomes current. Pure.
 */

export type NavList = 'change' | 'decide' | 'note';

export type NavItem = {list: NavList; key: string; page: number; /** Its place on the page, top to bottom. */ y: number};

export type NavStep = {kind: 'page'; page: number} | {kind: 'read'; page: number} | null;

function byPlace(a: NavItem, b: NavItem): number {
  return a.page - b.page || a.y - b.y;
}

/** The pages with changes or To decide items, in order (notes don't count). */
export function pagesWithEdits(items: NavItem[]): number[] {
  return [...new Set(items.filter(item => item.list !== 'note').map(item => item.page))].sort((a, b) => a - b);
}

/**
 * ‹ Edits ›: the next (or previous) page from `page` with changes or To decide items; an unread
 * page on the way is read first, since it may have some; null when there is none.
 */
export function pageWithEdits(items: NavItem[], page: number, direction: 1 | -1, unread: number[]): NavStep {
  const pages = pagesWithEdits(items);
  const candidate = direction === 1 ? pages.find(number => number > page) : [...pages].reverse().find(number => number < page);
  const lower = direction === 1 ? page + 1 : candidate !== undefined ? candidate + 1 : -Infinity;
  const upper = direction === 1 ? (candidate !== undefined ? candidate - 1 : Infinity) : page - 1;
  const between = unread.filter(number => number >= lower && number <= upper).sort((a, b) => (a - b) * direction);
  if (between.length > 0) {
    return {kind: 'read', page: between[0]};
  }
  return candidate !== undefined ? {kind: 'page', page: candidate} : null;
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

/** Below every place on a page: where the To decide list starts for the navigation. */
const DECIDE_Y = Number.MAX_SAFE_INTEGER / 2;

/** A change as the navigation needs it: its paragraph and where in its text it starts. */
export type NavChange = {key: string; page: number; textboxUuid: string; textStart: number};

/**
 * The items of the read pages with their place on the page (page pixels): a change by its
 * paragraph's place and how far into the paragraph it starts, a new paragraph below the one it
 * follows; a note by its own rect. To decide items come after the page's text, in the order of
 * its list under the text (top to bottom by their rect, technical-design-page-parts-to-decide.md §3.4).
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
  [...toDecide]
    .map((item, index) => ({item, index}))
    .sort((a, b) => (a.item.rect?.top ?? Number.MAX_SAFE_INTEGER) - (b.item.rect?.top ?? Number.MAX_SAFE_INTEGER) || a.index - b.index)
    .forEach(({item}, order) => items.push({list: 'decide', key: item.key, page: item.page, y: DECIDE_Y + order}));
  notes.forEach(note => items.push({list: 'note', key: note.key, page: note.page, y: note.rect.top}));
  return items;
}

/**
 * The panel's ‹ ›: the item before or after `key` on its page, top to bottom (changes, To decide
 * items and notes alike); null at the page's first or last item.
 */
export function stepOnPage(items: NavItem[], key: string, direction: 1 | -1): NavItem | null {
  const current = items.find(item => item.key === key);
  if (!current) {
    return null;
  }
  const onPage = items.filter(item => item.page === current.page).sort(byPlace);
  return onPage[onPage.indexOf(current) + direction] ?? null;
}

/** The first item of a page, top to bottom, whatever its kind (the panel opens it). */
export function topItemOfPage(items: NavItem[], page: number): NavItem | null {
  return items.filter(item => item.page === page).sort(byPlace)[0] ?? null;
}
