import type {PlannedTextboxChunk, PlannedTextboxPage} from '../../importPlan';
import type {StyledTextboxInsert} from '../../textboxInsert';
import type {NoteEdit} from '../edit';

/**
 * A text import as an edit of the note: its pages go in one after the other, from the page shown (when
 * it is free) or right after it. Titles go over the dividers and headings, and links whose sections
 * moved with the new pages are put right, like after every change. Pure.
 */

/** A thin frame around a textbox (NOTE's first frame style). */
const FRAME_STYLE_LINE = 1;

/** A planned textbox: left-aligned; a protected block's placeholder italic and framed. */
function importedTextbox({text, rect, userData, fontSize, fontPath, bold, placeholder}: PlannedTextboxChunk): StyledTextboxInsert {
  return {
    text,
    rect,
    userData,
    style: {
      fontSize,
      fontPath: fontPath || null,
      textAlign: 0,
      textBold: bold ? 1 : 0,
      textItalics: placeholder ? 1 : 0,
      textFrameWidthType: 0,
      textFrameStyle: placeholder ? FRAME_STYLE_LINE : 0,
      textEditable: 0,
    },
  };
}

/** `onCurrentPage`: the first planned page is the page shown, else every page is a new one after it. */
export function importEdit(pages: PlannedTextboxPage[], currentPage: number, onCurrentPage: boolean): NoteEdit {
  const first = onCurrentPage ? currentPage : currentPage + 1;
  const add = new Map(pages.map((page, index) => [first + index, page.chunks.map(importedTextbox)]));
  return {
    reason: 'inserting the text',
    insert: {at: currentPage + 1, count: onCurrentPage ? pages.length - 1 : pages.length},
    append: 0,
    add,
    update: [],
    remove: [],
    emptied: [],
    backup: {pages: [], titles: []},
    own: {pages: [...add.keys()], link: null},
  };
}
