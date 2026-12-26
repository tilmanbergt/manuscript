/**
 * The NOTE titles the plugin keeps over textboxes, so they show in the note's table of contents
 * (technical-design-linked-files.md §1.5, technical-design-outline-sections.md §4): every linked
 * file's divider and the aside divider (technical-design-aside-area.md §3.3) get exactly one title
 * of ours, and so does every heading (by the heading rule) whose level is one of the titled levels.
 * Titles of ours carry the block tag `k: 't'` — with the file's source id over a file's divider,
 * with `a` over the aside divider, with the level over a heading. What a page should get is planned here
 * from its elements; `actions/titleSync.ts` carries it out after an import, an Outline apply or on
 * Restore titles. Titles made by the user or another plugin are never touched; a textbox under such
 * a title gets none of ours.
 *
 * A title counts as covering a textbox when their rectangles overlap by at least half of the
 * smaller one: the host's `controlTrailNums` don't reliably name the page's element numbers (Kept
 * GTD found the same), and a textbox moved by the Outline leaves its old title behind, which then
 * no longer covers it and is replaced. A heading whose level changed gets a new title too (the
 * style follows the level). Pure.
 */
import {parseBlockTag, withHeadingMark} from './blockTag';
import {isAsideDivider} from './noteRegions';
import {intersectionRect, rectHeight, rectWidth} from './geometry';
import {headingLevel} from './headingRule';
import {headingLevelOf, type HeadingLevel} from './headingText';
import {plural} from './plural';
import {isNormalTextElement} from './textboxEditPlan';
import {ELEMENT_TYPE_TITLE, type PageElementData, type Rect} from './textboxModel';

/** A textbox that needs a title: a file's divider (its source id, level 0), the aside divider or a heading. */
export type TitleWanted = {numInPage: number; rect: Rect; sourceId: string | null; level: number; aside: boolean};

export type TitlePlan = {
  insert: TitleWanted[];
  /** Our titles that cover nothing they belong to any more (element numbers). */
  remove: number[];
};

function area(rect: Rect): number {
  return Math.max(0, rectWidth(rect)) * Math.max(0, rectHeight(rect));
}

export function titleRect(title: {X: number; Y: number; width: number; height: number}): Rect {
  return {left: title.X, top: title.Y, right: title.X + title.width, bottom: title.Y + title.height};
}

export function covers(titleArea: Rect, textRect: Rect): boolean {
  const overlap = intersectionRect(titleArea, textRect);
  const smaller = Math.min(area(titleArea), area(textRect));
  return !!overlap && smaller > 0 && area(overlap) >= 0.5 * smaller;
}

/** Whether an element is one of our titles (over a file's divider or a heading). */
export function isOwnTitle(element: Pick<PageElementData, 'type' | 'userData'>): boolean {
  return element.type === ELEMENT_TYPE_TITLE && parseBlockTag(element.userData)?.k === 't';
}

/**
 * `titleLevels`: the heading levels that get a title (none: file titles only); `defaultLevel`: the
 * level of a heading without `#`s (the heading rule, `headingRule.ts`).
 */
export function planTitles(elements: PageElementData[], titleLevels: number[] = [], defaultLevel: HeadingLevel = 1): TitlePlan {
  const titles = elements.flatMap(element => {
    if (element.type !== ELEMENT_TYPE_TITLE || !element.title) {
      return [];
    }
    const tag = parseBlockTag(element.userData);
    const own = tag?.k === 't';
    return [
      {
        numInPage: element.numInPage,
        rect: titleRect(element.title),
        own,
        sourceId: tag?.s ?? null,
        level: tag?.h ?? 0,
        aside: tag?.a === 1,
      },
    ];
  });
  const wanted = elements.flatMap((element): TitleWanted[] => {
    if (!element.textBox) {
      return [];
    }
    const rect = element.textBox.textRect;
    const tag = parseBlockTag(element.userData);
    if (tag?.k === 'f' && tag.s) {
      return [{numInPage: element.numInPage, rect, sourceId: tag.s, level: 0, aside: false}];
    }
    if (isAsideDivider(tag)) {
      return [{numInPage: element.numInPage, rect, sourceId: null, level: 0, aside: true}];
    }
    // Being under a title doesn't count here: a title is what this plans.
    const level = headingLevel({text: element.textBox.textContentFull ?? '', tag}, {defaultLevel});
    const foreign = titles.some(title => !title.own && covers(title.rect, rect));
    return level > 0 && titleLevels.includes(level) && !foreign
      ? [{numInPage: element.numInPage, rect, sourceId: null, level, aside: false}]
      : [];
  });
  const kept = new Set<number>();
  const insert: TitleWanted[] = [];
  for (const want of wanted) {
    const title = titles.find(
      item =>
        item.own &&
        !kept.has(item.numInPage) &&
        item.sourceId === want.sourceId &&
        item.aside === want.aside &&
        (want.sourceId !== null || want.aside || item.level === want.level) &&
        covers(item.rect, want.rect),
    );
    if (title) {
      kept.add(title.numInPage);
    } else {
      insert.push(want);
    }
  }
  return {
    insert,
    remove: titles.filter(item => item.own && !kept.has(item.numInPage)).map(item => item.numInPage),
  };
}

/** What taking over the NOTE titles of a page means (technical-design-note-title-takeover.md §4). */
export type TakeoverPlan = {
  /** The titles not ours that cover a textbox: they go (element numbers). */
  titles: number[];
  /** Each covered textbox's new `userData`: marked as a heading of the default level unless its `#`s decide. */
  textboxes: Map<number, string | null>;
};

/**
 * Takes over the NOTE titles made by the user or another plugin that cover a textbox on the page:
 * they go, our titles follow (`planTitles`, by the heading rule), and the textbox keeps being a
 * heading through the mark in its tag (a text with `#`s needs none). Titles over handwriting or
 * over nothing stay. Pure.
 */
export function planTakeover(elements: PageElementData[], now: Date): TakeoverPlan {
  const textboxes = elements.filter(isNormalTextElement);
  const titles: number[] = [];
  const marked = new Map<number, string | null>();
  for (const element of elements) {
    if (element.type !== ELEMENT_TYPE_TITLE || !element.title || isOwnTitle(element)) {
      continue;
    }
    const titleArea = titleRect(element.title);
    const covered = textboxes.filter(textbox => covers(titleArea, textbox.textBox.textRect));
    if (covered.length === 0) {
      continue;
    }
    titles.push(element.numInPage);
    for (const textbox of covered) {
      const text = textbox.textBox.textContentFull ?? '';
      const userData = typeof textbox.userData === 'string' ? textbox.userData : null;
      marked.set(textbox.numInPage, headingLevelOf(text) > 0 ? userData : withHeadingMark(userData, true, now));
    }
  }
  return {titles, textboxes: marked};
}

/** The sentence for pages (0-based) whose titles could not be written, "" for none: every action says it alike. */
export function failedTitlesNote(pages: number[]): string {
  if (pages.length === 0) {
    return '';
  }
  const numbers = pages.map(page => page + 1).join(', ');
  return ` The titles on ${pages.length === 1 ? 'page' : 'pages'} ${numbers} could not be set: Restore titles in Settings tries again.`;
}

/** The line for NOTE titles of others taken over, or null for none: the check and the result say it alike. */
export function takeoverNote(count: number): string | null {
  return count > 0 ? `${plural(count, 'NOTE title')} taken over as headings` : null;
}
