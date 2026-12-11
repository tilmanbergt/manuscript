import type {CaretTextbox} from '../textboxView';
import {charPositionInWord} from '../../textOffsets';
import {characterAt} from './exact';
import {letterZone} from './swap';
import type {SlashShape} from '../shapes/slash';

/**
 * Where a slash through one letter acts (technical-design-mark-dialogue.md §7,
 * technical-design-fine-marks.md §4): the character it crosses at a line's middle. Alone it
 * deletes it; with tagged text after it, the text replaces it. Its shape is pass 1's
 * (`marks/shapes/slash.ts`). Pure.
 */

/** A slash at most this many line heights wide (a slanted one is wider than a letter). */
const SLASH_MAX_WIDTH_LINES = 1.6;

/**
 * How close (in characters) to the edge between two letters the slash may cross the line's
 * middle before the letter is a close call (technical-design-replace-panel.md §4).
 */
export const SLASH_EDGE_CHARS = 0.25;

export const SLASH_BETWEEN_LETTERS = 'The slash is close to the next letter.';

export type SlashPlace =
  | {kind: 'letter'; uuid: string; lineIndex: number; offset: number; uncertain?: string}
  | {kind: 'refused'; uuid: string; reason: string};

/** Whether `x` falls this close to the edge between two letters of its word (not its outer edges). */
function nearLetterEdge(words: CaretTextbox['words'], x: number): boolean {
  const word = words.find(item => x >= item.left && x <= item.right);
  if (!word) {
    return false;
  }
  const length = Math.max(1, word.end - word.start);
  const position = charPositionInWord(word, x);
  const fraction = position - Math.floor(position);
  const nearPrevious = fraction < SLASH_EDGE_CHARS && Math.floor(position) > 0;
  const nearNext = fraction > 1 - SLASH_EDGE_CHARS && Math.floor(position) < length - 1;
  return nearPrevious || nearNext;
}

/**
 * Which character of a measured textbox the slash marks: it must cross a line's middle, be of
 * that line's letter size (half to one and a half line heights long, at most 1.6 line heights
 * wide), and cross a character there. The letter is where it crosses the small letters' middle,
 * whatever its slant; it is uncertain only when that point is close to the edge between two
 * letters. Null when it is no slash on this textbox.
 */
export function placeSlash(slash: SlashShape, box: CaretTextbox): SlashPlace | null {
  for (const line of box.lines) {
    const height = Math.max(1, line.bottom - line.top);
    const centre = (line.top + line.bottom) / 2;
    // It crosses the line's middle by a margin; a flat slash, little taller than the letters'
    // middle part, by a quarter of its own height.
    const band = Math.min(0.15 * height, 0.25 * (slash.rect.bottom - slash.rect.top));
    if (slash.rect.top > centre - band || slash.rect.bottom < centre + band) {
      continue;
    }
    const words = box.words.filter(word => word.lineIndex === line.index);
    if (words.length === 0 || slash.length < 0.5 * height || slash.length > 1.5 * height) {
      continue;
    }
    const wide = slash.rect.right - slash.rect.left;
    if (wide > SLASH_MAX_WIDTH_LINES * height) {
      continue;
    }
    // Where the slash crosses the small letters' middle: the letter it is drawn through.
    const {top, bottom} = slash;
    const middle = letterZone(line, box.xHeight).mid;
    const t = bottom.y === top.y ? 0.5 : (middle - top.y) / (bottom.y - top.y);
    const x = top.x + (bottom.x - top.x) * Math.min(1, Math.max(0, t));
    const offset = characterAt(words, x);
    if (offset === null || /\s/.test(box.text.charAt(offset))) {
      return {
        kind: 'refused',
        uuid: box.uuid,
        reason: 'A slash marks one letter; to join two words, use the close-up arc.',
      };
    }
    return {
      kind: 'letter',
      uuid: box.uuid,
      lineIndex: line.index,
      offset,
      ...(nearLetterEdge(words, x) ? {uncertain: SLASH_BETWEEN_LETTERS} : {}),
    };
  }
  return null;
}
