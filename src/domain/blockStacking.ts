/**
 * The one rule for where the next block goes on the pages (technical-design-fonts-layout.md §3.1).
 * The import, Clean up layout, the Outline's Apply and the aside area all stack blocks with it;
 * they differ only in what they feed in: which gaps, where they start, when they may stop.
 *
 * A block goes to the top of the next page when it starts a page (a linked file's divider, a
 * heading of a level set to break), when it doesn't fit below the one before, or when it is a
 * heading and the blocks it must stay with don't fit below it either ("keep with next"). A block
 * first on its page always stays there, so nothing loops: a block or a heading run taller than a
 * page is placed as it comes. Pure.
 */
import type {Rect} from './textboxModel';

/** The part of a page textboxes are stacked in. */
export type PageFrame = {top: number; bottom: number};

export type Placement = {page: number; rect: Rect};

export type StackCursor = {page: number; y: number; firstOnPage: boolean};

export type StackItem = {
  height: number;
  /** Space above it when it isn't first on its page. */
  gap: number;
  /** A linked file's divider, a heading of a level set to break. */
  startsPage?: boolean;
  /** A heading: what must fit below it too (`keepWithNextHeight`); 0 for other blocks. */
  keepWithNext?: number;
};

/** A cursor at the top of `page`, before its first block. */
export function stackStart(page: number, frame: PageFrame): StackCursor {
  return {page, y: frame.top, firstOnPage: true};
}

/** Where `item` goes from `cursor`: this page or the top of the next one, and the cursor after it. */
export function placeNext(
  cursor: StackCursor,
  item: StackItem,
  frame: PageFrame,
): {page: number; top: number; next: StackCursor} {
  const bottom = cursor.y + item.gap + item.height;
  const keep = item.keepWithNext ?? 0;
  // Keeping a heading with what follows only helps when both fit on an empty page; else it would
  // end the next page alone just the same.
  const keepFits = keep > 0 && item.height + keep <= frame.bottom - frame.top;
  const newPage =
    !cursor.firstOnPage &&
    (Boolean(item.startsPage) || bottom > frame.bottom || (keepFits && bottom + keep > frame.bottom));
  const page = newPage ? cursor.page + 1 : cursor.page;
  const top = newPage || cursor.firstOnPage ? frame.top : cursor.y + item.gap;
  return {page, top, next: {page, y: top + item.height, firstOnPage: false}};
}

export type KeepItem = {height: number; gap: number; heading?: boolean; startsPage?: boolean};

/**
 * What the heading at `index` needs below it: the run of headings directly after it and the first
 * other block after the run, with their gaps. 0 for a block that isn't a heading, and nothing
 * counts from a block that starts a page anyway.
 */
export function keepWithNextHeight(items: KeepItem[], index: number): number {
  if (!items[index]?.heading) {
    return 0;
  }
  let total = 0;
  for (let next = index + 1; next < items.length; next++) {
    const item = items[next];
    if (item.startsPage) {
      break;
    }
    total += item.gap + item.height;
    if (!item.heading) {
      break;
    }
  }
  return total;
}

export type StackBox = KeepItem & {id: string};

/** Every box stacked down the pages from the top of `firstPage`: its page and top. */
export function stackBoxes(
  boxes: StackBox[],
  frame: PageFrame,
  firstPage: number,
): {places: Map<string, {page: number; top: number}>; pageCount: number} {
  const places = new Map<string, {page: number; top: number}>();
  let cursor = stackStart(firstPage, frame);
  boxes.forEach((box, index) => {
    const placed = placeNext(cursor, {...box, keepWithNext: keepWithNextHeight(boxes, index)}, frame);
    places.set(box.id, {page: placed.page, top: placed.top});
    cursor = placed.next;
  });
  return {places, pageCount: boxes.length === 0 ? 0 : cursor.page - firstPage + 1};
}
