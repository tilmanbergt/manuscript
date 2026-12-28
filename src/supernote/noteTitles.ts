import {PluginFileAPI} from 'sn-plugin-lib';
import type {Rect} from '../domain/textboxModel';
import {ELEMENT_TYPE_TITLE} from '../domain/textboxModel';
import {titleRect} from '../domain/noteTitlesPlan';
import {createElementOn, insertBuiltElements, type ElementBuilder} from './pageElementInsert';
import {tryApiResult} from './sdkResult';
import {logInfo} from '../utils/log';

/**
 * NOTE title elements (headings) written by the plugin (technical-design-linked-files.md §1.5),
 * the way Kept GTD writes them and Ratta describes it: an element of type 100 whose `title`
 * carries the covered textbox's rectangle, its number in `controlTrailNums` and the style, inserted
 * on the page through the file API. The style and the covered element live on `element.title`,
 * not on the element itself (host facts §3).
 */

export type TitleInsert = {
  /** `numInPage` of the textbox the title covers. */
  textBoxNum: number;
  rect: Rect;
  /** 1 black, 2 light grey, 3 dark grey, 4 shadow (0 would remove the title). */
  style: number;
  userData: string;
};

function titleBuilder(insert: TitleInsert): ElementBuilder {
  return async page => {
    const element = await createElementOn(page, ELEMENT_TYPE_TITLE);
    element.userData = insert.userData;
    element.title = {
      X: insert.rect.left,
      Y: insert.rect.top,
      width: insert.rect.right - insert.rect.left,
      height: insert.rect.bottom - insert.rect.top,
      page,
      style: insert.style,
      controlTrailNums: [insert.textBoxNum],
    };
    return element;
  };
}

/** Inserts titles on one page of the note file in one call. */
export function insertTitles(notePath: string, page: number, inserts: TitleInsert[]): Promise<void> {
  return insertBuiltElements(notePath, page, inserts.map(titleBuilder), `Could not add the titles on page ${page + 1}.`);
}

type RawTitle = {X?: number; Y?: number; width?: number; height?: number};

/**
 * The rects of the NOTE titles on a page as NOTE lists them (`getTitles`), or null when it doesn't
 * answer. Headings go by the page's title elements; the report compares the two.
 */
export async function readTitleRects(notePath: string, page: number): Promise<Rect[] | null> {
  const titles = tryApiResult<RawTitle[]>(await PluginFileAPI.getTitles(notePath, [page]));
  if (titles === null) {
    logInfo('NoteTitles', 'titleAreas:unavailable', {page: page + 1});
    return null;
  }
  return titles
    .map(title => ({X: Number(title.X ?? 0), Y: Number(title.Y ?? 0), width: Number(title.width ?? 0), height: Number(title.height ?? 0)}))
    .filter(title => title.width > 0 && title.height > 0)
    .map(titleRect);
}
