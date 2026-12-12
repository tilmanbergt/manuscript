/**
 * What the review tells the user about a mark, in plain words (technical-design-mark-dialogue.md
 * §13, technical-design-review-clarity.md §2–§3): why strokes are no mark or a change can't be
 * made (To decide), and why a place is worth a look (the panel's unsure note). Each says what is
 * wrong and, where it helps, what to do, in the user's words: no "marker", rendered lines, layers
 * or textbox numbers (a test keeps them out of every reason in `marks/`). Pure.
 */

export const NO_MARK_REASON = 'None of these strokes reads as a mark: a strike with a loop, a slash, or a caret.';

export const MARK_STROKES_UNREADABLE = 'The selected strokes could not be read.';

export const STROKES_NO_MARK = 'These strokes over the text read as no mark.';

export const NO_MARK_FOR_TEXT =
  'No mark was found just before it. Select a mark for it, or insert it right here as a new paragraph.';

/** Handwriting in brackets that waits (technical-design-bracket-text.md §7). */
export const BRACKET_NO_SIGN =
  'Brackets without + or circle after them. Select a mark for this text, or insert it right here as a new paragraph.';
export const BRACKET_NO_MARK =
  'A circle after the brackets, but no mark right before the text. Select a mark for it, or insert it right here as a new paragraph.';

/** Why a strike's line can't be read or placed. */
export const STRIKE_REASONS = {
  tooShort: 'The line is too short to read as a strike.',
  tooSteep: 'The line is too steep to read as a strike.',
  turnsBack: 'The line turns back like a caret, so it is no strike.',
  notOneTextbox: 'The strike is not clearly on one paragraph: draw it over the words of one paragraph.',
  noLayout: "The words of this paragraph couldn't be measured, so the strike can't find them.",
  lines: 'The strike runs over more than one line: draw one strike per line, or set where it starts and ends.',
  noLine: "The strike's line couldn't be found: draw it again over the words.",
  noWord: 'The strike covers no word enough: draw it right across the words.',
} as const;

/** A strike over more words than one change takes. */
export const strikeTooLong = (words: number): string => `The strike would delete ${words} words at once, too many for one change.`;

/** Tagged text that is not between paragraphs. */
export const textOverParagraph = (name: string): string =>
  `${name} lies over the text of a paragraph: move it between two paragraphs, or select its mark.`;
export const textBesideParagraph = (name: string): string =>
  `${name} is beside a paragraph, not between two: put it above or below, or select its mark.`;

/** Why a place is worth a look: one sentence, shown as it is above "Looks right". */
export const UNSURE = {
  slashNearEdge: 'The slash is close to the next letter: is it the right one?',
  caretBetweenLines: "The caret's tip was between two lines; it went to the nearer one.",
  caretInsideWord: "The caret's tip was inside a word; it went to the word's edge.",
  swapCutsWord: 'An edge of the swap cuts into a word: is it where you meant?',
  commaOrApostrophe: 'Comma or apostrophe? Tap the right one below.',
  circleNotRead: "The mark in the circle wasn't read: tap the one it is.",
} as const;
