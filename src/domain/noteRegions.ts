/**
 * Where the aside area starts (technical-design-aside-area.md §1.2): the one place that knows it,
 * so the write-back, the Outline, the layout of an apply and the DOCX export agree. The aside area
 * is the end of the note from the first aside divider (block tag `k: 'a'`) on; everything in it is
 * in no file and is never written or exported. It holds one named part per divider: "Set aside" and
 * the thinking pages (a divider with a number, technical-design-thinking-pages.md §4). Position
 * decides, not a tag on the textbox: a textbox moved above the divider is back in the text.
 *
 * NOTE's copies keep the tag. A divider pasted into the text would put everything after it outside
 * the text, so a divider with a textbox above it on its page and another one of the same id later in
 * the note counts as plain text (`dividersOf`).
 *
 * Notes set aside before the divider existed carry `a` on the set-aside textboxes. Without a "Set
 * aside" divider, the aside area starts at the first such textbox after the last textbox of a linked
 * file's text, so a set-aside block moved back by hand doesn't pull the text after it into the aside
 * area. Pure.
 */
import type {BlockTag} from './blockTag';

type TagOf<T> = (item: T) => BlockTag | null | undefined;

/** Whether a tag is an aside divider's ("Set aside" or a thinking page's title). */
export function isAsideDivider(tag: BlockTag | null | undefined): boolean {
  return tag?.k === 'a';
}

/** A set-aside textbox of a note from before the divider (legacy). */
function setAsideBefore(tag: BlockTag | null | undefined): boolean {
  return tag?.a === 1 && tag.k !== 't';
}

/** The indexes of the aside dividers among `items` (in reading order), copies pasted into the text left out. */
export function dividersOf<T extends {page: number}>(items: T[], tagOf: TagOf<T>): number[] {
  return items.flatMap((item, index) => {
    const tag = tagOf(item);
    if (!isAsideDivider(tag)) {
      return [];
    }
    const belowText = index > 0 && items[index - 1].page === item.page;
    const pasted = belowText && items.some((other, at) => at > index && isAsideDivider(tagOf(other)) && tagOf(other)?.id === tag?.id);
    return pasted ? [] : [index];
  });
}

/**
 * The index of the first item of the aside area (a divider, or the first legacy set-aside
 * textbox), or null when the note has none. `items` in reading order.
 */
export function asideStart<T extends {page: number}>(items: T[], tagOf: TagOf<T>): number | null {
  const dividers = dividersOf(items, tagOf);
  const first = dividers[0] ?? null;
  if (dividers.some(index => tagOf(items[index])?.t === undefined)) {
    return first;
  }
  const before = items.slice(0, first ?? items.length).map(tagOf);
  let lastLinked = -1;
  before.forEach((tag, index) => {
    if (tag?.s && !setAsideBefore(tag) && tag.k !== 't') {
      lastLinked = index;
    }
  });
  const legacy = before.findIndex((tag, index) => index > lastLinked && setAsideBefore(tag));
  return legacy >= 0 ? legacy : first;
}

/** Items split at the aside area's start: the text, and the aside area (its divider included). */
export function splitAtAside<T extends {page: number}>(items: T[], tagOf: TagOf<T>): {text: T[]; aside: T[]} {
  const start = asideStart(items, tagOf);
  return start === null
    ? {text: items, aside: []}
    : {text: items.slice(0, start), aside: items.slice(start)};
}
