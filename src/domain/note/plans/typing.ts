import {parseBlockTag, pieceTag, withHeadingMark} from '../../blockTag';
import {keepWithNextHeight, placeNext, type KeepItem, type StackCursor} from '../../blockStacking';
import {fitText} from '../../cleanupLayout';
import {rectOverlapHeight, rectOverlapWidth} from '../../geometry';
import {headingLevelOf, headingTitleOf} from '../../headingText';
import {newTextboxStyle, styleForLevel} from '../../importSettings';
import {MAX_GAP} from '../../outlineLayout';
import {startsPage} from '../../pageLayout';
import {plural} from '../../plural';
import {isNormalTextElement} from '../../textboxEditPlan';
import type {Rect, TextboxData} from '../../textboxModel';
import {pageOfStart, type TypingStart} from '../../typingStart';
import {editOn, textboxOf, withStaleTitles, type NoteEdit} from '../edit';
import type {NoteElement} from '../model';
import {looseHandwriting, textAreaOf, type PlanContext} from './pageCheck';

/**
 * What was typed from a paragraph, a heading or an empty page, as one edit of the note
 * (technical-design-typing-screen.md §3.3): the paragraph with its new text, the new paragraphs after it,
 * and the text below them moved down as far as needed. What no longer fits goes to a new page right
 * after this one, so no other page changes. Nothing moves up. Pure.
 */

export type TypingPlan = {
  edit: NoteEdit;
  page: number;
  /** The new pages after it. */
  newPages: number;
  /** The text right after the typed one was on this page and goes to a new one. */
  nextMoves: boolean;
  /** The first words of what stands on the new pages: a heading's title, or null; and how many paragraphs. */
  onNewPages: {heading: string | null; others: number};
};

/** Handwriting may reach this far into the text's right edge: a comment beside it is no obstacle. */
const COMMENT_REACH = 30;

type Textbox = NoteElement & {textBox: TextboxData};

/** Something stacked down the pages: the paragraph typed in, a new one, or a row of textboxes below. */
type Item = KeepItem & {
  text: string;
  /** Puts it on a page of the edit. */
  place: (edit: Edit, page: number, top: number) => void;
  /** The textboxes it is made of already, and where they stand: they stay there when they can. */
  own?: {textboxes: Textbox[]; top: number; newText: boolean};
};

type Edit = ReturnType<typeof editOn>;

/** The part of the page typed text runs over: from the start down, as wide as the text. */
function reachOf(context: PlanContext, start: TypingStart): {column: Rect; bottom: number} {
  const area = textAreaOf(context);
  const page = pageOfStart(start);
  const texts = (context.pages.get(page) ?? []).filter(isNormalTextElement).map(element => element.textBox.textRect);
  // Text that already stands lower than the margin shows that the page is used that far.
  const bottom = Math.max(area.bottom, ...texts.map(rect => rect.bottom));
  const own = start.kind === 'page' ? null : textboxOf(context.pages, start.block).textBox.textRect;
  const column = {left: Math.min(area.left, own?.left ?? area.left), right: Math.max(area.right, own?.right ?? 0), top: own?.top ?? area.top, bottom};
  return {column, bottom};
}

/** Whether handwriting, a picture or a shape stands where the text would go. */
export function typingBlocked(context: PlanContext, start: TypingStart): boolean {
  const {column} = reachOf(context, start);
  const {right} = column;
  return looseHandwriting(context.pages.get(pageOfStart(start)) ?? [], {...column, right: right - COMMENT_REACH}).inTheWay;
}

/** The textboxes below the start in its column, those side by side as one row. */
function rowsBelow(textboxes: Textbox[], from: number, column: Rect, own: Textbox | null): Textbox[][] {
  const rows: Textbox[][] = [];
  const below = textboxes
    .filter(item => item !== own && item.textBox.textRect.top > from && rectOverlapWidth(item.textBox.textRect, column) > 0)
    .sort((a, b) => a.textBox.textRect.top - b.textBox.textRect.top);
  for (const textbox of below) {
    const rect = textbox.textBox.textRect;
    const row = rows.at(-1);
    const beside = row?.every(item => rectOverlapWidth(item.textBox.textRect, rect) === 0) && row.some(item => rectOverlapHeight(item.textBox.textRect, rect) > 0);
    if (row && beside) {
      row.push(textbox);
    } else {
      rows.push([textbox]);
    }
  }
  return rows;
}

const isHeading = ({textBox, userData}: Textbox): boolean => headingLevelOf(textBox.textContentFull ?? '') > 0 || parseBlockTag(userData)?.d === 1;

const at = (page: number, {numInPage, textBox}: Textbox) => ({page, numInPage, text: textBox.textContentFull ?? ''});

export async function planTyping(context: PlanContext, start: TypingStart, paragraphs: string[], now: Date): Promise<TypingPlan> {
  const {pages, settings, measureHeight} = context;
  if (typingBlocked(context, start)) {
    throw new Error(TYPING_BLOCKED);
  }
  const page = pageOfStart(start);
  const area = textAreaOf(context);
  const {column, bottom} = reachOf(context, start);
  const textboxes = (pages.get(page) ?? []).filter(isNormalTextElement);
  const own = start.kind === 'page' ? null : textboxes.find(item => item.numInPage === textboxOf(pages, start.block).numInPage) ?? null;
  const from = own?.textBox.textRect.top ?? -1;
  const rows = rowsBelow(textboxes, from, column, own);
  const {layout, import: imported} = settings;

  const items: Item[] = [];
  const existing = (row: Textbox[], gap: number): Item => {
    const top = Math.min(...row.map(item => item.textBox.textRect.top));
    return {
      text: row[0].textBox.textContentFull ?? '',
      height: Math.max(...row.map(item => item.textBox.textRect.bottom)) - top,
      gap,
      heading: row.length === 1 && isHeading(row[0]),
      own: {textboxes: row, top, newText: false},
      place: (edit, to, newTop) => {
        const move = newTop - top;
        row.forEach(item => {
          const {left, right, top: was, bottom: end} = item.textBox.textRect;
          edit.place(at(page, item), {page: to, rect: {left, right, top: was + move, bottom: end + move}, stays: to === page});
        });
      },
    };
  };
  /** A typed paragraph in textboxes of its own, cut when it is longer than a page. */
  const typed = async (text: string): Promise<Item[]> => {
    const style = newTextboxStyle(imported.structure, text);
    const place = {...area, left: column.left, right: column.right};
    const level = headingLevelOf(text);
    const fitted = await fitText({text, area: place, fontSize: style.fontSize, fontPath: style.fontPath ?? undefined, measureHeight});
    return fitted.map((piece, index) => {
      const heading = level > 0 && index === 0;
      const height = Math.ceil(piece.height);
      return {
        text: piece.text,
        height,
        gap: heading ? layout.headingGap : layout.blockGap,
        heading,
        startsPage: heading && startsPage({kind: 'heading', level}, layout),
        place: (edit, to, top) => edit.add(to, {text: piece.text, style, rect: {...place, top, bottom: top + height}, userData: null}),
      };
    });
  };
  /** The paragraph typed in: its textbox stays the same one, so its status and links stay with it. */
  const changed = async (textbox: Textbox, text: string): Promise<Item[]> => {
    const rect = textbox.textBox.textRect;
    const level = headingLevelOf(text);
    const style = level > 0 ? styleForLevel(imported.structure, level) : null;
    const look = style ? {fontSize: style.fontSize, textBold: style.bold ? 1 : 0, fontPath: style.fontPath} : {};
    const {fontSize, fontPath} = {...textbox.textBox, ...look};
    const fitted = await fitText({text, area: {...area, left: rect.left, right: rect.right}, fontSize: fontSize ?? 0, fontPath: fontPath ?? undefined, measureHeight});
    const block = at(page, textbox);
    return fitted.map((piece, index) => {
      const heading = level > 0 && index === 0;
      const height = Math.ceil(piece.height);
      return {
        text: piece.text,
        height,
        gap: heading ? layout.headingGap : layout.blockGap,
        heading,
        ...(index === 0 ? {own: {textboxes: [textbox], top: rect.top, newText: true}} : {}),
        place: (edit, to, top) => {
          const placed = {left: rect.left, right: rect.right, top, bottom: top + height};
          const {userData: tag, style: before} = edit.textbox(block);
          const whole = level > 0 ? withHeadingMark(tag, false, now) ?? tag : tag;
          const userData = fitted.length > 1 ? pieceTag(whole, index, now) : whole;
          if (index === 0) {
            edit.place(block, {page: to, rect: placed, stays: to === page}, {userData, textBox: {...look, textContentFull: piece.text}});
          } else {
            edit.add(to, {text: piece.text, style: {...before, ...look}, rect: placed, userData});
          }
        },
      };
    });
  };

  if (own && start.kind === 'after') {
    items.push(existing([own], 0));
  }
  const before = own && start.kind === 'in' ? (own.textBox.textContentFull ?? '').trim() : null;
  // The paragraph goes on in its textbox, also when something new is typed before it.
  const kept = before === null ? -1 : Math.max(0, paragraphs.indexOf(before));
  for (const [index, text] of paragraphs.entries()) {
    if (own && index === kept) {
      items.push(...(text === before ? [existing([own], layout.blockGap)] : await changed(own, text)));
    } else {
      items.push(...(await typed(text)));
    }
  }
  const firstBelow = items.length;
  let above = own ? own.textBox.textRect.bottom : null;
  for (const row of rows) {
    const top = Math.min(...row.map(item => item.textBox.textRect.top));
    const item = existing(row, above === null ? layout.blockGap : Math.min(MAX_GAP, top - above));
    items.push(item);
    above = top + item.height;
  }

  const below = new Set(rows.flat());
  const nothingAbove = !textboxes.some(item => item !== own && !below.has(item) && rectOverlapWidth(item.textBox.textRect, column) > 0);
  let cursor: StackCursor = {page, y: own ? from : area.top, firstOnPage: false};
  const places = items.map((item, index): {page: number; top: number} => {
    const here = cursor.page === page;
    const first = index === 0 && firstBelow > 0;
    // Text below stays where it was on this page, unless the text above needs the room.
    const gap = first ? 0 : here && item.own && index >= firstBelow ? Math.max(item.gap, item.own.top - cursor.y) : item.gap;
    const next =
      first && nothingAbove
        ? {page, top: cursor.y, next: {page, y: cursor.y + item.height, firstOnPage: false}}
        : placeNext(cursor, {...item, gap, keepWithNext: keepWithNextHeight(items, index)}, {top: area.top, bottom: here ? bottom : area.bottom});
    cursor = next.next;
    return {page: next.page, top: Math.round(next.top)};
  });
  const stands = ({own: was}: Item, {page: to, top}: {page: number; top: number}) => !!was && !was.newText && to === page && top === Math.round(was.top);
  const changing = new Set(items.flatMap((item, index) => (item.own && !stands(item, places[index]) ? item.own.textboxes : [])));
  const edit = editOn(pages, [page], now, textbox => changing.has(textbox as Textbox));
  if (own && before !== null && paragraphs.length === 0) {
    edit.remove(at(page, own));
  }
  items.forEach((item, index) => {
    if (!stands(item, places[index])) {
      item.place(edit, places[index].page, places[index].top);
    }
  });
  const newPages = cursor.page - page;
  const moved = items.filter((_, index) => places[index].page > page);
  const planned = edit.finish({
    reason: 'writing the typed text',
    insert: {at: page + 1, count: newPages},
    own: {pages: Array.from({length: newPages + 1}, (_, index) => page + index), link: null},
  });
  return {
    edit: withStaleTitles(planned, pages, own && before !== null && paragraphs[kept] !== before ? [at(page, own)] : [], {
      titleLevels: settings.outline.titleLevels,
      defaultLevel: settings.outline.defaultHeadingLevel,
    }),
    page,
    newPages,
    nextMoves: firstBelow < items.length && places[firstBelow].page > page,
    onNewPages: {heading: moved[0]?.heading ? headingTitleOf(moved[0].text) : null, others: moved.length - (moved[0]?.heading ? 1 : 0)},
  };
}

export const TYPING_BLOCKED =
  'Handwriting, a picture or a shape stands where the text would go: turn it into text, move it into the margin or erase it first.';

/** "the new page 5", "the new pages 5–6". */
export const newPagesName = ({page, newPages}: Pick<TypingPlan, 'page' | 'newPages'>): string =>
  newPages === 1 ? `the new page ${page + 2}` : `the new pages ${page + 2}–${page + 1 + newPages}`;

export function typingMessage(plan: TypingPlan): string {
  const {heading, others} = plan.onNewPages;
  if (plan.newPages === 0) {
    return `Page ${plan.page + 1} is updated.`;
  }
  const names = [heading ? `“${heading}”` : null, others > 0 ? plural(others, 'paragraph') : null].filter(Boolean).join(' and ');
  return `Page ${plan.page + 1} is updated. ${names} ${moved(heading, others)} on ${newPagesName(plan)}.`;
}

const moved = (heading: string | null, others: number): string => ((heading ? 1 : 0) + others === 1 ? 'is' : 'are');
