import {
  firstItemOfPage,
  navItemsOf,
  nextPageWithChanges,
  pageWithEdits,
  pagesWithEdits,
  stepOnPage,
  topItemOfPage,
  type NavItem,
} from '../../../src/domain/pageView/reviewNav';

const items: NavItem[] = [
  {list: 'change', key: 'c1', page: 0, y: 100},
  {list: 'decide', key: 'd1', page: 0, y: 300},
  {list: 'change', key: 'c2', page: 0, y: 500},
  {list: 'note', key: 'n1', page: 0, y: 400},
  {list: 'note', key: 'n3', page: 3, y: 100},
  {list: 'change', key: 'c3', page: 3, y: 200},
];

describe('pagesWithEdits', () => {
  it('lists the pages with changes or To decide items; notes alone do not count', () => {
    expect(pagesWithEdits(items)).toEqual([0, 3]);
    expect(pagesWithEdits([items[4]])).toEqual([]);
  });
});

describe('pageWithEdits', () => {
  it('goes to the next or previous page with edits, past pages without', () => {
    expect(pageWithEdits(items, 0, 1, [])).toEqual({kind: 'page', page: 3});
    expect(pageWithEdits(items, 3, -1, [])).toEqual({kind: 'page', page: 0});
    expect(pageWithEdits(items, 1, 1, [])).toEqual({kind: 'page', page: 3});
  });

  it('reads an unread page on the way first', () => {
    expect(pageWithEdits(items, 0, 1, [2, 5])).toEqual({kind: 'read', page: 2});
    expect(pageWithEdits(items, 3, -1, [1, 2])).toEqual({kind: 'read', page: 2});
  });

  it('reads on past the last page with edits while pages are unread, then stops', () => {
    expect(pageWithEdits(items, 3, 1, [5])).toEqual({kind: 'read', page: 5});
    expect(pageWithEdits(items, 3, 1, [])).toBeNull();
    expect(pageWithEdits(items, 0, -1, [])).toBeNull();
  });
});

describe('firstItemOfPage', () => {
  it('takes the first change, else To decide, else note', () => {
    expect(firstItemOfPage(items, 0)?.key).toBe('c1');
    expect(firstItemOfPage([items[1], items[3]], 0)?.key).toBe('d1');
    expect(firstItemOfPage([items[3]], 0)?.key).toBe('n1');
    expect(firstItemOfPage(items, 1)).toBeNull();
  });
});

describe('nextPageWithChanges', () => {
  it('finds the next page with changes', () => {
    expect(nextPageWithChanges(items, 0)).toBe(3);
    expect(nextPageWithChanges(items, 3)).toBeNull();
  });
});

describe('navItemsOf', () => {
  it('places a change by its paragraph and its start, a note by its rect, To decide after the text in list order', () => {
    const placed = navItemsOf(
      [
        {key: 'c1', page: 0, textboxUuid: 'a', textStart: 50},
        {key: 'c2', page: 0, textboxUuid: 'gone', textStart: 0},
      ],
      [
        {key: 'd2', page: 0, rect: null},
        {key: 'd1', page: 0, rect: {top: 120}},
      ],
      [{key: 'n1', page: 1, rect: {top: 300}}],
      (page, uuid) => (uuid === 'a' ? {top: 100, bottom: 200, length: 100} : null),
    );
    expect(placed).toEqual([
      {list: 'change', key: 'c1', page: 0, y: 150},
      {list: 'change', key: 'c2', page: 0, y: 1},
      {list: 'decide', key: 'd1', page: 0, y: Number.MAX_SAFE_INTEGER / 2},
      {list: 'decide', key: 'd2', page: 0, y: Number.MAX_SAFE_INTEGER / 2 + 1},
      {list: 'note', key: 'n1', page: 1, y: 300},
    ]);
    expect(stepOnPage(placed, 'c1', 1)?.key).toBe('d1');
  });
});

describe('stepOnPage and topItemOfPage', () => {
  const onPages: NavItem[] = [
    {list: 'change', key: 'c2', page: 1, y: 50},
    {list: 'decide', key: 'd1', page: 1, y: 30},
    {list: 'change', key: 'c1', page: 1, y: 10},
    {list: 'note', key: 'n1', page: 2, y: 5},
  ];
  it('steps through a page top to bottom and stops at its ends', () => {
    expect(stepOnPage(onPages, 'c1', 1)?.key).toBe('d1');
    expect(stepOnPage(onPages, 'd1', 1)?.key).toBe('c2');
    expect(stepOnPage(onPages, 'c2', 1)).toBeNull();
    expect(stepOnPage(onPages, 'c1', -1)).toBeNull();
    expect(stepOnPage(onPages, 'unknown', 1)).toBeNull();
  });
  it('opens the top item of a page', () => {
    expect(topItemOfPage(onPages, 1)?.key).toBe('c1');
    expect(topItemOfPage(onPages, 2)?.key).toBe('n1');
    expect(topItemOfPage(onPages, 3)).toBeNull();
  });
});
