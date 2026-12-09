import {firstItemOfPage, navItemsOf, nextItem, nextPageWithChanges, type NavItem} from '../../../src/domain/pageView/reviewNav';

const items: NavItem[] = [
  {list: 'change', key: 'c1', page: 0, y: 100},
  {list: 'decide', key: 'd1', page: 0, y: 300},
  {list: 'change', key: 'c2', page: 0, y: 500},
  {list: 'note', key: 'n1', page: 0, y: 400},
  {list: 'note', key: 'n3', page: 3, y: 100},
  {list: 'change', key: 'c3', page: 3, y: 200},
];

describe('nextItem', () => {
  it('steps through changes and To decide items in place order, skipping notes', () => {
    expect(nextItem(items, {list: 'change', key: 'c1'}, 0, 1, [])).toEqual({kind: 'item', item: items[1]});
    expect(nextItem(items, {list: 'decide', key: 'd1'}, 0, 1, [])).toEqual({kind: 'item', item: items[2]});
  });

  it('crosses pages, reading an unread page on the way first', () => {
    expect(nextItem(items, {list: 'change', key: 'c2'}, 0, 1, [])).toEqual({kind: 'item', item: items[5]});
    expect(nextItem(items, {list: 'change', key: 'c2'}, 0, 1, [2, 5])).toEqual({kind: 'read', page: 2});
    expect(nextItem(items, {list: 'change', key: 'c3'}, 3, -1, [1, 2])).toEqual({kind: 'read', page: 2});
  });

  it('reads on past the last item while pages are unread, then stops', () => {
    expect(nextItem(items, {list: 'change', key: 'c3'}, 3, 1, [5])).toEqual({kind: 'read', page: 5});
    expect(nextItem(items, {list: 'change', key: 'c3'}, 3, 1, [])).toBeNull();
    expect(nextItem(items, {list: 'change', key: 'c1'}, 0, -1, [])).toBeNull();
  });

  it('without a current item, starts from the page', () => {
    expect(nextItem(items, null, 1, 1, [])).toEqual({kind: 'item', item: items[5]});
    expect(nextItem(items, null, 1, 1, [1])).toEqual({kind: 'read', page: 1});
    expect(nextItem(items, null, 3, -1, [])).toEqual({kind: 'item', item: items[2]});
  });

  it('an item gone after a drop: starts from its page', () => {
    expect(nextItem(items, {list: 'change', key: 'gone'}, 3, 1, [])).toEqual({kind: 'item', item: items[5]});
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
  it('places a change by its paragraph and its start, To decide and notes by their rect', () => {
    const placed = navItemsOf(
      [
        {key: 'c1', page: 0, textboxUuid: 'a', textStart: 50},
        {key: 'c2', page: 0, textboxUuid: 'gone', textStart: 0},
      ],
      [{key: 'd1', page: 0, rect: {top: 120}}],
      [{key: 'n1', page: 1, rect: {top: 300}}],
      (page, uuid) => (uuid === 'a' ? {top: 100, bottom: 200, length: 100} : null),
    );
    expect(placed).toEqual([
      {list: 'change', key: 'c1', page: 0, y: 150},
      {list: 'change', key: 'c2', page: 0, y: 1},
      {list: 'decide', key: 'd1', page: 0, y: 120},
      {list: 'note', key: 'n1', page: 1, y: 300},
    ]);
  });
});
