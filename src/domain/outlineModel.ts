import {parseBlockTag} from './blockTag';
import {DEFAULT_HEADING_CONTEXT, headingLevel, type HeadingContext} from './headingRule';
import {asideStart, dividersOf} from './noteRegions';
import type {Rect} from './textboxModel';
import type {ScannedTextBox} from './exportClassification';
import type {PageReview} from './manuscriptPages';
import type {NoteCount} from './notes/outlineNotes';

/**
 * The Manuscript Outline (technical-design-manuscript.md §5.1): every textbox of the note as one
 * block in reading order, with its status (kept in the plugin, by block tag) and the edits still
 * pending on it (from the pages the Review has read).
 *
 * What a block is: a linked file's divider (its tag) starts the file's section; whether any other
 * textbox is a heading, and of which level, is the heading rule's (`headingRule.ts`).
 *
 * The aside area (technical-design-aside-area.md): its divider is a block of its own kind that
 * starts a section like a file; every block from it on is `aside`, by position (`noteRegions.ts`).
 * A file's divider there is just text: the area belongs to no file. Pure.
 */

export type BlockStatus = 'open' | 'review' | 'final';

export const BLOCK_STATUSES: BlockStatus[] = ['open', 'review', 'final'];

export const STATUS_GLYPH: Record<BlockStatus, string> = {open: '○', review: '◐', final: '●'};
export const STATUS_LABEL: Record<BlockStatus, string> = {open: 'Open', review: 'Review', final: 'Final'};

export type OutlineBlock = {
  /** The block tag's id, else `page:numInPage` for this read only. */
  key: string;
  tagId: string | null;
  page: number;
  numInPage: number;
  /** Where it is on its page (layout of a rebuild). */
  rect: Rect;
  text: string;
  firstLine: string;
  /** Empty when the block is short enough to show whole in its first line. */
  lastLine: string;
  kind: OutlineBlockKind;
  /** File and the aside divider 0, heading 1–3, paragraph null. */
  level: number | null;
  /** A linked file's divider (its name under a title): the file's source id. */
  fileSource: string | null;
  /** In the aside area (the divider and everything after it): in no file, never written. */
  aside: boolean;
  /** A thinking page's title: its number (technical-design-thinking-pages.md §4); else null. */
  thinking: number | null;
  /** A linked block: its file and block (`source:index`), so pieces of one block go together. */
  sourceBlock: string | null;
  /** Which piece of its block (0 for the first or only one). */
  piece: number;
  /** A protected block's placeholder: keeps its own style. */
  placeholder: boolean;
  status: BlockStatus;
  /** Edits waiting on this block; null while its page is not read by the Review. */
  pendingEdits: number | null;
  /** Its comments and images (technical-design-comments-images.md §6); missing when none. */
  notes?: NoteCount;
};

export type OutlineBlockKind = 'file' | 'heading' | 'paragraph' | 'aside';

/**
 * What the Outline shows: the text — everything, blocks with edits waiting, blocks not final yet —
 * or only the aside area (technical-design-aside-area.md §2.3); the two never mix.
 */
export type OutlineFilter = 'all' | 'edits' | 'notFinal' | 'aside';

export const OUTLINE_FILTERS: OutlineFilter[] = ['all', 'edits', 'notFinal', 'aside'];

/** How blocks are told apart beyond their text: the heading rule's context (`headingRule.ts`). */
export type OutlineOptions = HeadingContext;

export const DEFAULT_OUTLINE_OPTIONS: OutlineOptions = DEFAULT_HEADING_CONTEXT;

/** About one line of a row: the text is cut at a word near this many characters. */
const LINE_CHARS = 64;

/** The start of a text, cut at a word, with "…" when cut. */
export function firstLineOf(text: string, chars = LINE_CHARS): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= chars) {
    return flat;
  }
  const cut = flat.lastIndexOf(' ', chars);
  return `${flat.slice(0, cut > chars / 2 ? cut : chars)} …`;
}

/** The end of a text, cut at a word, with "…" before it; empty when the first line shows it all. */
export function lastLineOf(text: string, chars = LINE_CHARS): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= chars) {
    return '';
  }
  const from = flat.length - chars;
  const cut = flat.indexOf(' ', from);
  return `… ${flat.slice(cut >= 0 && cut < from + chars / 2 ? cut + 1 : from)}`;
}

/** How many changes the Review lists on each textbox of the read pages: `page:numInPage` → count. */
export function pendingByTextbox(pages: Record<number, PageReview>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [key, review] of Object.entries(pages)) {
    if (review.state !== 'read') {
      continue;
    }
    for (const change of review.preview.changes) {
      if (change.kind === 'newParagraph') {
        continue;
      }
      const id = `${key}:${change.numInPage}`;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

export function buildOutline(
  items: ScannedTextBox[],
  statuses: Record<string, BlockStatus>,
  pages: Record<number, PageReview>,
  options: OutlineOptions = DEFAULT_OUTLINE_OPTIONS,
): OutlineBlock[] {
  const pending = pendingByTextbox(pages);
  const tags = items.map(item => parseBlockTag(item.userData));
  const asideFrom = asideStart(items, item => parseBlockTag(item.userData)) ?? items.length;
  const dividers = new Set(dividersOf(items, item => parseBlockTag(item.userData)));
  // A textbox copied in NOTE keeps its tag: only the first one goes by the id, so that no change of
  // the outline mistakes one for the other.
  const seen = new Set<string>();
  return items.map((item, index) => {
    const tag = tags[index];
    const tagId = tag?.id ?? null;
    const place = `${item.page}:${item.numInPage}`;
    const copy = tagId !== null && seen.has(tagId);
    seen.add(tagId ?? place);
    const aside = index >= asideFrom;
    const divider = dividers.has(index);
    const fileSource = tag?.k === 'f' && tag.s && !aside ? tag.s : null;
    const level = fileSource || divider ? 0 : headingLevel({text: item.text, tag, underTitle: item.underTitle}, options);
    return {
      key: tagId && !copy ? tagId : place,
      tagId,
      page: item.page,
      numInPage: item.numInPage,
      rect: item.rect ?? {left: 0, top: 0, right: 0, bottom: 0},
      text: item.text,
      firstLine: firstLineOf(item.text),
      lastLine: lastLineOf(item.text),
      kind: divider ? 'aside' : fileSource ? 'file' : level ? 'heading' : 'paragraph',
      level: fileSource || divider ? 0 : level || null,
      fileSource,
      aside,
      thinking: divider ? tag?.t ?? null : null,
      sourceBlock: tag?.s && tag.i !== undefined ? `${tag.s}:${tag.i}` : null,
      piece: tag?.p ?? 0,
      placeholder: tag?.k === 'x',
      status: (tagId && statuses[tagId]) || 'open',
      pendingEdits: pages[item.page]?.state === 'read' ? pending.get(place) ?? 0 : null,
    };
  });
}

/** How deep a block starts a section: a file and the aside divider 0, a heading its level; a paragraph none. */
export function rank(block: Pick<OutlineBlock, 'kind' | 'level'>): number {
  return block.kind === 'paragraph' ? Infinity : block.level ?? Infinity;
}

export function matchesFilter(block: OutlineBlock, filter: OutlineFilter): boolean {
  if (filter === 'aside' || block.aside) {
    return filter === 'aside' && block.aside;
  }
  if (filter === 'edits') {
    return (block.pendingEdits ?? 0) > 0;
  }
  if (filter === 'notFinal') {
    return block.status !== 'final';
  }
  return true;
}

/** The stored statuses: block id → status; anything unreadable is dropped. */
export function parseBlockStatuses(json: string | null): Record<string, BlockStatus> {
  if (!json) {
    return {};
  }
  try {
    const value = JSON.parse(json) as {statuses?: Record<string, unknown>};
    const result: Record<string, BlockStatus> = {};
    for (const [id, status] of Object.entries(value?.statuses ?? {})) {
      if (BLOCK_STATUSES.includes(status as BlockStatus)) {
        result[id] = status as BlockStatus;
      }
    }
    return result;
  } catch {
    return {};
  }
}

/** The statuses as stored; "open" is the default and isn't stored. */
export function serializeBlockStatuses(statuses: Record<string, BlockStatus>): string {
  const kept = Object.fromEntries(Object.entries(statuses).filter(([, status]) => status !== 'open'));
  return JSON.stringify({version: 1, statuses: kept}, null, 2);
}
