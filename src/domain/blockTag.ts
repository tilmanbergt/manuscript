/**
 * The block tag (technical-design-manuscript.md §5.2, decision D2): `tbt:b:` plus compact JSON in a
 * textbox's `userData`. It gives a textbox an identity that survives page reads, renumbering and
 * saves (uuids and numbers don't, host facts §3). The Outline uses `id` for a block's status; the
 * source link (technical-design-source-link.md) adds `s` (source), `i` (source block) and `p`
 * (piece); linked files (technical-design-linked-files.md) add the file divider and its title; the
 * aside area (technical-design-aside-area.md) adds its divider, thinking pages
 * (technical-design-thinking-pages.md §4) their title and links. Pure.
 */

const PREFIX = 'tbt:b:';

export type BlockKind = 'x' | 'f' | 't' | 'a' | 'l';
const KINDS: BlockKind[] = ['x', 'f', 't', 'a', 'l'];

export type BlockTag = {
  v: 1;
  id: string;
  /** Source id (technical-design-source-link.md). */
  s?: string;
  /** Block index in the source. */
  i?: number;
  /** Piece of a block cut by the import. */
  p?: number;
  /**
   * "x": the placeholder of a protected block (technical-design-source-link.md §2.5).
   * "f": a file divider, the textbox with a linked file's name that starts its part of the note.
   * "t": a NOTE title element of ours, over a file divider (technical-design-linked-files.md §1),
   * a heading (technical-design-outline-sections.md §4) or the aside divider.
   * "a": the aside divider, the textbox "Set aside" that starts the aside area: everything after it
   * in reading order is in no file (technical-design-aside-area.md §1). With `t` it is the title of
   * a thinking page.
   * "l": a link element of ours on a thinking page, to the block `to`.
   */
  k?: BlockKind;
  /** A title of ours over a heading: the heading's level (1–3). */
  h?: number;
  /**
   * On a textbox: a heading at the default level without `#`s in its text, taken over from a NOTE
   * title (technical-design-note-title-takeover.md §3, `headingRule.ts`). Goes once Manuscript writes
   * the heading, which then has its `#`s. Never on a piece after the first.
   */
  d?: 1;
  /**
   * On a title of ours: it is the aside divider's title. On a textbox: set aside by an older
   * version, before the aside divider existed; such textboxes still mark where the aside area
   * starts in a note without divider (`noteRegions.ts`). Not written on textboxes any more.
   */
  a?: 1;
  /** On an aside divider: a thinking page's number, the 1 in "T1". */
  t?: number;
  /** On a link of ours: the id of the block it leads to. */
  to?: string;
  /** On a textbox of a thinking page: the comment the page started from. */
  c?: 1;
};

export function formatBlockTag(tag: BlockTag): string {
  return `${PREFIX}${JSON.stringify(tag)}`;
}

/** The tag in `userData`, or null for anything else (no tag, another plugin's, broken). */
export function parseBlockTag(userData: unknown): BlockTag | null {
  if (typeof userData !== 'string' || !userData.startsWith(PREFIX)) {
    return null;
  }
  try {
    const value = JSON.parse(userData.slice(PREFIX.length)) as Record<string, unknown>;
    if (value?.v !== 1 || typeof value.id !== 'string' || !value.id) {
      return null;
    }
    const tag: BlockTag = {v: 1, id: value.id};
    if (typeof value.s === 'string') {
      tag.s = value.s;
    }
    if (Number.isInteger(value.i)) {
      tag.i = value.i as number;
    }
    if (Number.isInteger(value.p)) {
      tag.p = value.p as number;
    }
    if (KINDS.includes(value.k as BlockKind)) {
      tag.k = value.k as BlockKind;
    }
    if (value.a === 1) {
      tag.a = 1;
    }
    if (Number.isInteger(value.h)) {
      tag.h = value.h as number;
    }
    if (value.d === 1) {
      tag.d = 1;
    }
    if (Number.isInteger(value.t)) {
      tag.t = value.t as number;
    }
    if (typeof value.to === 'string') {
      tag.to = value.to;
    }
    if (value.c === 1) {
      tag.c = 1;
    }
    return tag;
  } catch {
    return null;
  }
}

/** A new block id: "b-" + time in base 36 + four random characters. */
export function newBlockId(now: Date, random: () => number = Math.random): string {
  const tail = Array.from({length: 4}, () => Math.floor(random() * 36).toString(36)).join('');
  return `b-${now.getTime().toString(36)}${tail}`;
}

/** The tag of a linked file's divider textbox. */
export function dividerTag(sourceId: string, now: Date): BlockTag {
  return {v: 1, id: newBlockId(now), s: sourceId, k: 'f'};
}

/** The tag of the NOTE title element over a linked file's divider. */
export function titleTag(sourceId: string, now: Date): BlockTag {
  return {v: 1, id: newBlockId(now), s: sourceId, k: 't'};
}

/** The tag of the NOTE title element of ours over a heading of this level. */
export function headingTitleTag(level: number, now: Date): BlockTag {
  return {v: 1, id: newBlockId(now), k: 't', h: level};
}

/** The tag of the aside divider textbox. */
export function asideDividerTag(now: Date): BlockTag {
  return {v: 1, id: newBlockId(now), k: 'a'};
}

/** The tag of a thinking page's title textbox: an aside divider with its number. */
export function thinkingTitleTag(number: number, now: Date): BlockTag {
  return {...asideDividerTag(now), t: number};
}

/** The tag of a link of ours to the block `to`. */
export function linkTag(to: string, now: Date): BlockTag {
  return {v: 1, id: newBlockId(now), k: 'l', to};
}

/** The tag of the textbox a thinking page started from (a comment's text). */
export function commentTextTag(now: Date): BlockTag {
  return {v: 1, id: newBlockId(now), c: 1};
}

/** The tag of the NOTE title element of ours over the aside divider. */
export function asideTitleTag(now: Date): BlockTag {
  return {v: 1, id: newBlockId(now), k: 't', a: 1};
}

/**
 * A textbox's `userData` with the default-heading mark set or cleared. A textbox without a tag of
 * ours gets one when it is marked (its own `userData` is not ours to keep, as for a status); one
 * without a tag that isn't marked stays as it is.
 */
export function withHeadingMark(userData: string | null, marked: boolean, now: Date): string | null {
  const tag = parseBlockTag(userData);
  if (!tag) {
    return marked ? formatBlockTag({v: 1, id: newBlockId(now), d: 1}) : userData;
  }
  const next: BlockTag = {...tag};
  if (marked) {
    next.d = 1;
  } else {
    delete next.d;
  }
  return formatBlockTag(next);
}

/**
 * The tag of piece `index` of a block cut by Clean up: the first keeps the block's tag (without a
 * piece number), the others get their own id and no default-heading mark (only a block's first
 * piece can be a heading). Untagged and not linked: only the first piece keeps it.
 */
export function pieceTag(userData: string | null, index: number, now: Date): string | null {
  const tag = parseBlockTag(userData);
  if (!tag) {
    return index === 0 ? userData : null;
  }
  const rest: BlockTag = {...tag};
  delete rest.p;
  if (index === 0) {
    return formatBlockTag(rest);
  }
  if (!tag.s || tag.i === undefined) {
    return null;
  }
  delete rest.d;
  return formatBlockTag({...rest, id: newBlockId(now), p: index});
}
