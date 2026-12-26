import {rectHeight, rectWidth} from '../domain/geometry';
import {ELEMENT_TYPE_LINK, type Rect} from '../domain/textboxModel';
import {LINK_FONT_SIZE} from '../domain/thinkingLinks';
import {createElementOn, insertBuiltElements, type ElementBuilder} from './pageElementInsert';

/**
 * Links to a page of the same note (technical-design-thinking-pages.md §2, §5): text link elements
 * (type 600) as Kept GTD writes them, put on the page through the file API so they can carry a tag.
 */

export type LinkInsert = {
  rect: Rect;
  /** The page it opens, counted from 0. */
  destPage: number;
  text: string;
  userData: string;
};

/** `element.link`'s codes: a text link, underlined, to a page of a note. */
const CATEGORY_TEXT = 0;
const STYLE_UNDERLINE = 0;
const TYPE_NOTE_PAGE = 0;

function linkBuilder(notePath: string, insert: LinkInsert): ElementBuilder {
  return async page => {
    const element = await createElementOn(page, ELEMENT_TYPE_LINK);
    element.userData = insert.userData;
    element.link = {
      category: CATEGORY_TEXT,
      X: insert.rect.left,
      Y: insert.rect.top,
      width: rectWidth(insert.rect),
      height: rectHeight(insert.rect),
      page,
      style: STYLE_UNDERLINE,
      linkType: TYPE_NOTE_PAGE,
      destPath: notePath,
      destPage: insert.destPage,
      fontSize: LINK_FONT_SIZE,
      fullText: insert.text,
      showText: insert.text,
      italic: 0,
      controlTrailNums: [],
    };
    return element;
  };
}

/** Puts links on one page of the note file in one call. */
export function insertLinks(notePath: string, page: number, inserts: LinkInsert[]): Promise<void> {
  return insertBuiltElements(
    notePath,
    page,
    inserts.map(insert => linkBuilder(notePath, insert)),
    `Could not add the links on page ${page + 1}.`,
  );
}
