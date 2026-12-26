/**
 * What stands where on a thinking page (technical-design-thinking-pages.md §5): the places for the
 * links under its title, a link's text, where a moved text goes on the page, and which links no
 * longer say where their block is. Pure.
 */
import type {ScannedLink} from './exportClassification';
import {parseBlockTag} from './blockTag';
import {rectsOverlap, rectWidth} from './geometry';
import {headingTitleOf} from './headingText';
import {titleRect} from './noteTitlesPlan';
import {firstLineOf} from './outlineModel';
import {isNormalTextElement} from './textboxEditPlan';
import {ELEMENT_TYPE_LINK, ELEMENT_TYPE_TITLE, type PageElementData, type Rect} from './textboxModel';

export const LINK_FONT_SIZE = 28;
/** Two columns of four links, one line each. */
const COLUMNS = 2;
const ROWS = 4;
const ROW_HEIGHT = 48;
const LINK_HEIGHT = 40;
const COLUMN_GAP = 24;
/** Below the title and below the links. */
const SPACE = 16;
/** Letters of a title in a link: with the page they fit a column on the narrowest page. */
const LINK_CHARS = 24;

/** The places for links under a title that ends at `titleBottom`, column by column in each row. */
export function linkSlots(area: Rect, titleBottom: number): Rect[] {
  const width = Math.floor((rectWidth(area) - (COLUMNS - 1) * COLUMN_GAP) / COLUMNS);
  return Array.from({length: ROWS * COLUMNS}, (_, index) => {
    const left = area.left + (index % COLUMNS) * (width + COLUMN_GAP);
    const top = titleBottom + SPACE + Math.floor(index / COLUMNS) * ROW_HEIGHT;
    return {left, top, right: left + width, bottom: top + LINK_HEIGHT};
  });
}

/** Where text may start on the page with the title: below the places for links. */
export function belowLinks(titleBottom: number): number {
  return titleBottom + SPACE + ROWS * ROW_HEIGHT + SPACE;
}

/** The first place nothing on the page touches, or null. */
export function freeSlot(slots: Rect[], taken: Rect[]): Rect | null {
  return slots.find(slot => !taken.some(rect => rectsOverlap(slot, rect))) ?? null;
}

/** A section's name: its heading without `#`s, or a text's first words. */
export function sectionTitle(text: string, chars = 40): string {
  return firstLineOf(headingTitleOf(text.trim()), chars);
}

/** "The first steps · p. 4", cut at a word so it stays on one line. */
export function linkText(text: string, page: number): string {
  return `${sectionTitle(text, LINK_CHARS)} · p. ${page + 1}`;
}

/** Whether an element is a link of ours. */
export function isOwnLink(element: Pick<PageElementData, 'type' | 'userData'>): boolean {
  return element.type === ELEMENT_TYPE_LINK && parseBlockTag(element.userData)?.k === 'l';
}

/**
 * The place an element states itself: a textbox, NOTE title, link or picture. Null for strokes and
 * drawings, whose place is the recognizer's rectangle (`supernote/elementRect.ts`); for the others
 * that rectangle says nothing about where they are.
 */
export function statedRect(element: PageElementData): Rect | null {
  if (element.type === ELEMENT_TYPE_TITLE && element.title) {
    return titleRect(element.title);
  }
  if (element.type === ELEMENT_TYPE_LINK && element.link) {
    return titleRect(element.link);
  }
  return element.textBox?.textRect ?? element.picture?.rect ?? null;
}

/** An element of ours on a thinking page (textbox, link) or a NOTE title: its place; null for anything else. */
function ownRect(element: PageElementData): Rect | null {
  return isNormalTextElement(element) || element.type === ELEMENT_TYPE_TITLE || isOwnLink(element) ? statedRect(element) : null;
}

/** Where a text goes: on this page from `top`, or on a new page after it, and why. */
export type TextPlace = {top: number} | {newPage: 'content' | 'full'};

/**
 * The place for a text of this height on a thinking page's last page: below the lowest textbox, link
 * or title when there is nothing else and room is left, else a new page. No gap between
 * handwriting is searched (R7). `from`: the text starts there or lower (below the links' places).
 */
export function placeOnPage(elements: PageElementData[], height: number, area: Rect, gap: number, from = area.top): TextPlace {
  const rects = elements.map(ownRect);
  if (rects.some(rect => rect === null)) {
    return {newPage: 'content'};
  }
  const bottoms = rects.map(rect => (rect as Rect).bottom);
  const top = Math.ceil(Math.max(from, ...bottoms.map(bottom => bottom + gap)));
  return bottoms.length === 0 || top + height <= area.bottom ? {top} : {newPage: 'full'};
}

/** A textbox a link may lead to. */
export type LinkTarget = {text: string; page: number};

/** A link to write anew on its place: with the right page and title. */
export type LinkFix = {link: ScannedLink; target: LinkTarget; text: string};

/**
 * The links whose block has another page or title than they say. A link whose block is gone stays as
 * it is (the Thinking tab says so).
 */
export function planLinks(links: ScannedLink[], targets: Map<string, LinkTarget>): LinkFix[] {
  return links.flatMap(link => {
    const target = targets.get(link.to);
    if (!target) {
      return [];
    }
    const text = linkText(target.text, target.page);
    return link.destPage === target.page && link.text === text ? [] : [{link, target, text}];
  });
}

/** Each textbox with an id by that id; a copy later in the note doesn't replace the first one. */
export function linkTargets(textboxes: Array<{id: string | null; text: string; page: number}>): Map<string, LinkTarget> {
  const targets = new Map<string, LinkTarget>();
  for (const {id, text, page} of textboxes) {
    if (id && !targets.has(id)) {
      targets.set(id, {text, page});
    }
  }
  return targets;
}
