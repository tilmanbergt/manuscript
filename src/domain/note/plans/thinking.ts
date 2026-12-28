import {commentTextTag, formatBlockTag, linkTag, newBlockId, parseBlockTag, thinkingTitleTag} from '../../blockTag';
import {rectHeight, rectWidth} from '../../geometry';
import {newTextboxStyle} from '../../importSettings';
import type {OutlineBlock} from '../../outlineModel';
import {textArea} from '../../pageLayout';
import type {StyledTextboxInsert} from '../../textboxInsert';
import type {Rect} from '../../textboxModel';
import {belowLinks, freeSlot, linkSlots, linkText, placeOnPage, statedRect, type TextPlace} from '../../thinkingLinks';
import type {NewThinkingPage, ThinkingPage} from '../../thinkingPages';
import {editOn, pageAfterInsert, pagesAfter, textboxOf, withStaleTitles, type NewLink, type NoteEdit} from '../edit';
import {linksOf} from '../scan';
import type {PlanContext} from './pageCheck';

/**
 * Making a thinking page, moving a comment or a paragraph there, and linking to it, as one edit of the
 * note (technical-design-thinking-pages.md §5.1): the page, the text on it, the paragraph gone from
 * where it was, the section's id and the link back. A comment's handwriting is not part of it: that is
 * taken off its page afterwards (`actions/thinkingPages.ts`). Pure.
 */

/** What moves: a comment (its recognized text) or a paragraph of the text. */
export type MoveSource = {kind: 'comment'; id: string; text: string} | {kind: 'paragraph'; block: OutlineBlock};

export type ThinkingChange = {
  /** An open thinking page, or a new one to make. */
  target: ThinkingPage | NewThinkingPage;
  /** The text to move there; null: an empty new page, or only a link on an open one. */
  source: MoveSource | null;
  /** The section or paragraph the page links back to, if any. */
  home: OutlineBlock | null;
};

export type ThinkingPlan = {
  edit: NoteEdit;
  /** The thinking page's title page afterwards. */
  page: number;
  /** The page has no place left for the link. */
  noRoom: boolean;
};

const opened = (target: ThinkingChange['target']): ThinkingPage | null => ('block' in target ? target : null);

function areaOf({pageSize, settings}: PlanContext): Rect {
  if (!pageSize) {
    throw new Error('Could not read the current page size.');
  }
  return textArea(pageSize, settings.layout);
}

/** A comment's text as a new textbox, at the area's top. */
async function commentText({settings, measureHeight}: PlanContext, text: string, area: Rect, startsPage: boolean, now: Date): Promise<StyledTextboxInsert> {
  const style = newTextboxStyle(settings.import.structure, text);
  const height = await measureHeight(text, rectWidth(area), style.fontSize, style.fontPath ?? undefined, undefined);
  return {
    text,
    style,
    rect: {...area, bottom: area.top + Math.ceil(height)},
    // What a page started from is marked, so it can be left out when the page goes into the text.
    userData: startsPage ? formatBlockTag(commentTextTag(now)) : null,
  };
}

/** The title textbox of a new thinking page, in the style of a `#` heading. */
async function titleText({settings, measureHeight}: PlanContext, {name, number}: NewThinkingPage, area: Rect, now: Date): Promise<StyledTextboxInsert> {
  const style = newTextboxStyle(settings.import.structure, `# ${name}`);
  const height = await measureHeight(name, rectWidth(area), style.fontSize, style.fontPath ?? undefined, undefined);
  return {
    text: name,
    style,
    rect: {...area, bottom: area.top + Math.ceil(height)},
    userData: formatBlockTag(thinkingTitleTag(number, now)),
  };
}

const placed = (insert: StyledTextboxInsert, top: number): StyledTextboxInsert => ({
  ...insert,
  rect: {...insert.rect, top, bottom: top + rectHeight(insert.rect)},
});

/** Where a text of this height goes on an open thinking page: on its last page, or a new one after it. */
function placeFor({pages, settings}: PlanContext, target: ThinkingPage, height: number, area: Rect): TextPlace {
  const from = target.lastPage === target.page ? belowLinks(textboxOf(pages, target.block).textBox.textRect.bottom) : area.top;
  return placeOnPage(pages.get(target.lastPage) ?? [], height, area, settings.layout.blockGap, from);
}

/** The place a text would get on an open thinking page, for the question before it moves. */
export async function thinkingPlace(context: PlanContext, source: MoveSource, target: ThinkingPage): Promise<TextPlace> {
  const area = areaOf(context);
  const {rect} = source.kind === 'paragraph' ? source.block : await commentText(context, source.text, area, false, new Date());
  return placeFor(context, target, rectHeight(rect), area);
}

export async function planThinking(context: PlanContext, {target, source, home}: ThinkingChange, now: Date): Promise<ThinkingPlan> {
  const {pages, settings} = context;
  const area = areaOf(context);
  const open = opened(target);
  const moving = source?.kind === 'paragraph' ? source.block : null;
  const edit = editOn(pages, moving ? [moving.page] : [], now);

  // The section gets an id when it has none: the link names it.
  const homeTag = home ? edit.textbox(home).userData : null;
  const homeId = home ? parseBlockTag(homeTag)?.id ?? newBlockId(now) : null;
  if (home && homeId && !parseBlockTag(homeTag)) {
    edit.update(home, {userData: formatBlockTag({v: 1, id: homeId}), textBox: {}});
  }

  let moved: StyledTextboxInsert | null = null;
  if (source?.kind === 'comment') {
    moved = await commentText(context, source.text, area, !open, now);
  } else if (moving) {
    const {textBox, style, userData} = edit.textbox(moving);
    moved = {text: textBox.textContentFull ?? '', style, rect: {...textBox.textRect}, userData};
    edit.remove(moving);
  }

  const page = open?.page ?? pages.size;
  const written: number[] = [];
  const add = (at: number, insert: StyledTextboxInsert) => {
    written.push(at);
    edit.add(at, insert);
  };
  let insert = {at: pages.size, count: 0};
  let append = 0;
  let lastPage = page;
  if (open) {
    lastPage = open.lastPage;
    if (moved) {
      const place = placeFor(context, open, rectHeight(moved.rect), area);
      const newPage = 'newPage' in place;
      if (newPage) {
        lastPage += 1;
        insert = {at: lastPage, count: 1};
      }
      add(lastPage, placed(moved, newPage ? area.top : place.top));
    }
  } else {
    const title = await titleText(context, target, area, now);
    add(page, title);
    append = 1;
    if (moved) {
      const top = belowLinks(title.rect.bottom);
      // A text that doesn't fit under the links starts the page's second page.
      const fits = top + rectHeight(moved.rect) <= area.bottom;
      lastPage += fits ? 0 : 1;
      append = fits ? 1 : 2;
      add(lastPage, placed(moved, fits ? top : area.top));
    }
  }

  const planned = edit.finish({
    reason: source ? 'moving a text to a thinking page' : open ? 'linking the thinking page' : 'making a thinking page',
    insert,
    append,
    own: {pages: [...new Set([...written, ...(moving ? [pageAfterInsert(insert, moving.page)] : [])])], link: null},
  });
  const {link, noRoom} = home && homeId ? linkBack(pagesAfter(pages, planned), {page, lastPage, open}, home, homeId, area, insert, now) : NO_LINK;
  return {
    edit: withStaleTitles({...planned, own: {pages: planned.own?.pages ?? [], link}}, pages, [], {
      titleLevels: settings.outline.titleLevels,
      defaultLevel: settings.outline.defaultHeadingLevel,
    }),
    page,
    noRoom,
  };
}

const NO_LINK: {link: NewLink | null; noRoom: boolean} = {link: null, noRoom: false};

/** The link to the section on the title page, unless the thinking page has one already. */
function linkBack(
  after: ReturnType<typeof pagesAfter>,
  {page, lastPage, open}: {page: number; lastPage: number; open: ThinkingPage | null},
  home: OutlineBlock,
  homeId: string,
  area: Rect,
  insert: NoteEdit['insert'],
  now: Date,
): typeof NO_LINK {
  for (let at = page; at <= lastPage; at++) {
    if (linksOf(at, after.get(at) ?? []).some(link => link.to === homeId)) {
      return NO_LINK;
    }
  }
  const elements = after.get(page) ?? [];
  const title = open ? textboxOf(after, open.block) : elements.find(element => element.textBox);
  const bottom = title?.textBox?.textRect.bottom ?? area.top;
  const rect = freeSlot(linkSlots(area, bottom), elements.flatMap(element => statedRect(element) ?? element.drawnRect ?? []));
  if (!rect) {
    return {link: null, noRoom: true};
  }
  const destPage = pageAfterInsert(insert, home.page);
  return {
    link: {page, rect, destPage, text: linkText(home.text, destPage), userData: formatBlockTag(linkTag(homeId, now))},
    noRoom: false,
  };
}
