/**
 * The one rule for whether a textbox is a heading and of which level
 * (technical-design-note-title-takeover.md §2): the Outline, our NOTE titles, the write-back to a
 * linked file, the scan and the DOCX export all ask here. The Markdown syntax itself is
 * `headingText.ts`. The textbox's look never decides. Pure.
 *
 * First match:
 * 1. `#`s at the start of the text: their level.
 * 2. The block tag's default-heading mark (`d`, a heading Manuscript took over or made without
 *    `#`s): the default level.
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
 * A textbox's text and default-heading mark for a new level: 0 drops the `#`s and the mark; a text
 * with `#`s keeps the `#` form; one without gets the mark for the default level and `#`s for any
 * other.
 */
export function relevel(
  text: string,
  level: 0 | HeadingLevel,
  context: Pick<HeadingContext, 'defaultLevel'>,
): {text: string; marked: boolean} {
  if (level === 0) {
    return {text: withHeadingLevel(text, 0), marked: false};
  }
  if (headingLevelOf(text) === 0 && level === context.defaultLevel) {
    return {text, marked: true};
  }
  return {text: withHeadingLevel(text, level), marked: false};
}

/** The text as a linked file gets it: a heading without `#`s gets its level's `#`s there. */
export function fileHeadingText(text: string, level: 0 | HeadingLevel): string {
  return level > 0 && headingLevelOf(text) === 0 ? withHeadingLevel(text, level) : text;
}
