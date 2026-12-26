/**
 * The one rule for whether a textbox is a heading and of which level
 * (technical-design-note-title-takeover.md §2): the Outline, our NOTE titles, the write-back to a
 * linked file, the scan and the DOCX export all ask here. The Markdown syntax itself is
 * `headingText.ts`. The textbox's look never decides. Pure.
 *
 * First match:
 * 1. `#`s at the start of the text: their level.
 * 2. The block tag's default-heading mark (`d`, a heading taken over from a NOTE title and not
 *    written since): the default level.
 * 3. A linked file's record (notes linked before headings kept their `#`s on the page): its level.
 * 4. Covered by a NOTE title (anyone's): the default level.
 * Otherwise a paragraph (0).
 */
import type {BlockTag} from './blockTag';
import {headingLevelOf, withHeadingLevel, type HeadingLevel} from './headingText';

export type HeadingInputs = {
  text: string;
  tag: BlockTag | null;
  /** A NOTE title covers the textbox (`covers` in `noteTitlesPlan.ts`). */
  underTitle?: boolean;
};

export type HeadingContext = {
  /** The level of a heading without `#`s (Settings → Structure). */
  defaultLevel: HeadingLevel;
  /** A heading's level from its linked file's record, for notes linked before the `#`s stayed. */
  recordLevel?: (tag: BlockTag) => number | null;
};

export const DEFAULT_HEADING_CONTEXT: HeadingContext = {defaultLevel: 1};

const clamp = (level: number) => Math.min(3, Math.max(1, level)) as HeadingLevel;

/** 0 = paragraph. */
export function headingLevel(item: HeadingInputs, context: HeadingContext): 0 | HeadingLevel {
  const own = headingLevelOf(item.text);
  if (own) {
    return own;
  }
  if (item.tag?.d === 1) {
    return context.defaultLevel;
  }
  const recorded = item.tag && context.recordLevel ? context.recordLevel(item.tag) : null;
  if (recorded) {
    return clamp(recorded);
  }
  return item.underTitle ? context.defaultLevel : 0;
}

/**
 * A heading's text as Manuscript writes it, on the page and in a linked file: always with its
 * level's `#`s, so it stays a heading through Join, Split, typing and moving. A text that has `#`s
 * keeps them; a paragraph (0) stays as it is. A new level is `withHeadingLevel`.
 */
export function writtenHeadingText(text: string, level: 0 | HeadingLevel): string {
  return level > 0 && headingLevelOf(text) === 0 ? withHeadingLevel(text, level) : text;
}
