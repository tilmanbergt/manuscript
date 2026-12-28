import {
  Element,
  PluginCommAPI,
  PluginFileAPI,
  PluginNoteAPI,
  TextBox,
} from 'sn-plugin-lib';
import type {Size} from '../domain/importPlan';
import type {StyledTextboxInsert} from '../domain/textboxInsert';
import {announced} from './noteWrites';
import {assertApiSuccess, assertBooleanSuccess, saveSucceeded, type SdkResponse} from './sdkResult';
import {logInfo, logWarn} from '../utils/log';

/**
 * Reading and changing the current page through the SDK: note path, page, page size, page and
 * lasso elements, inserting, changing and deleting textboxes and other elements, saving the note,
 * and hiding the lasso box. Every read of "the open note" starts at `readCurrentNote`.
 */

/** The open note and the page NOTE shows (0-based). */
export type CurrentNote = {notePath: string; page: number};

/** The open note and its page; throws when NOTE doesn't say. */
export async function readCurrentNote(): Promise<CurrentNote> {
  const notePath = assertApiSuccess(
    (await PluginCommAPI.getCurrentFilePath()) as SdkResponse<string>,
    'Could not determine the current note path.',
  );
  const page = assertApiSuccess(
    (await PluginCommAPI.getCurrentPageNum()) as SdkResponse<number>,
    'Could not determine the current page.',
  );
  return {notePath, page};
}

/** The open note's path, or null; never throws (the pen-up record asks between strokes). */
export async function readCurrentNotePath(): Promise<string | null> {
  try {
    const response = (await PluginCommAPI.getCurrentFilePath()) as SdkResponse<string>;
    return response?.success && typeof response.result === 'string' ? response.result : null;
  } catch {
    return null;
  }
}

/** How many pages a note has. */
export async function readNotePageCount(notePath: string): Promise<number> {
  return assertApiSuccess(
    (await PluginFileAPI.getNoteTotalPageNum(notePath)) as SdkResponse<number>,
    'Could not determine the note page count.',
  );
}

/** The open note: its path, the page shown, and how many pages it has. */
export type NoteInfo = {notePath: string; currentPage: number; pageCount: number};

export async function readNoteInfo(): Promise<NoteInfo> {
  const {notePath, page} = await readCurrentNote();
  const pageCount = await readNotePageCount(notePath);
  return {notePath, currentPage: page, pageCount};
}

/** The open note as the Export screen shows it; the page count is left out when it can't be read. */
export type ExportNoteContext = {
  filePath: string;
  page: number | null;
  totalPages: number | null;
  pageInfo: string;
};

export async function refreshExportNoteContext(): Promise<ExportNoteContext> {
  const {notePath: filePath, page} = await readCurrentNote();
  let totalPages: number | null = null;
  try {
    totalPages = await readNotePageCount(filePath);
  } catch (error) {
    logInfo('DocxExport', 'noteContext:totalPagesUnavailable', {error: String(error)});
  }
  return {
    filePath,
    page,
    totalPages,
    pageInfo: page < 0 ? filePath : `${filePath}\nCurrent page: ${page + 1}${totalPages ? ` of ${totalPages}` : ''}`,
  };
}

/** A page's elements; `failureMessage` defaults to "Could not read page {page + 1}.". */
export async function readPageElements(notePath: string, page: number, failureMessage?: string): Promise<Element[]> {
  const elements = assertApiSuccess(
    (await PluginFileAPI.getElements(page, notePath)) as SdkResponse<Element[]>,
    failureMessage ?? `Could not read page ${page + 1}.`,
  );
  return elements ?? [];
}

export async function readPageSize(notePath: string, page: number): Promise<Size> {
  return assertApiSuccess(
    (await PluginFileAPI.getPageSize(notePath, page)) as SdkResponse<Size>,
    'Could not read the current page size.',
  );
}

/** A page of the open note as read for the Manuscript card. */
export type PageContext = {
  notePath: string;
  page: number;
  pageElements: Element[];
};

export async function readPageContext(notePath: string, page: number): Promise<PageContext> {
  return {notePath, page, pageElements: await readPageElements(notePath, page)};
}

export type CurrentNoteContext = {
  notePath: string;
  currentPage: number;
  pageSize: Size;
  pageElements: Element[];
};

/** The open note, its page, the page's size and its elements. */
export async function getCurrentNoteContext(): Promise<CurrentNoteContext> {
  const {notePath, page} = await readCurrentNote();
  const pageSize = await readPageSize(notePath, page);
  const {pageElements} = await readPageContext(notePath, page);
  return {notePath, currentPage: page, pageSize, pageElements};
}

/** The open page with the lasso's elements, for the lasso panel's actions. */
export async function getPageContext(): Promise<{
  notePath: string;
  page: number;
  pageWidth: number;
  pageHeight: number;
  lassoElements: Element[];
  pageElements: Element[];
}> {
  const context = await getCurrentNoteContext();
  const lassoElements = await getLassoElements();
  return {
    notePath: context.notePath,
    page: context.currentPage,
    pageWidth: context.pageSize.width,
    pageHeight: context.pageSize.height,
    lassoElements,
    pageElements: context.pageElements,
  };
}

export async function getLassoElements(): Promise<Element[]> {
  return assertApiSuccess(
    (await PluginCommAPI.getLassoElements()) as SdkResponse<Element[]>,
    'Could not read the current lasso selection.',
  );
}

export async function readPageSizeForDiagnostics(
  notePath: string,
  page: number,
): Promise<{width: number; height: number} | string> {
  try {
    const response = (await PluginFileAPI.getPageSize(notePath, page)) as SdkResponse<Size>;
    return response?.success && response.result
      ? response.result
      : `unavailable: ${response?.error?.message || 'no result'}`;
  } catch (error) {
    return `unavailable: ${String(error)}`;
  }
}

/** Shows `page` (0-based) of the open note in NOTE, under the plugin view. */
export async function jumpToNotePage(page: number): Promise<void> {
  assertBooleanSuccess((await PluginCommAPI.jumpToPage(page)) as SdkResponse<boolean>, `Could not go to page ${page + 1}.`);
}

/**
 * Saves the open note so the file API reads and writes what NOTE shows; throws "Could not save
 * the note before {reason}." when NOTE reports a failure (`saveSucceeded`), so nothing is changed
 * on a page that didn't save.
 */
export async function saveNote(reason: string): Promise<void> {
  const response = (await announced('save', {kind: 'saved'}, () => PluginNoteAPI.saveCurrentNote())) as SdkResponse<boolean>;
  if (!saveSucceeded(response)) {
    throw new Error(response?.error?.message || `Could not save the note before ${reason}.`);
  }
}

/** Saves the open note; false when NOTE reports a failure or the call throws. Never throws. */
export async function trySaveNote(): Promise<boolean> {
  try {
    return saveSucceeded((await announced('save', {kind: 'saved'}, () => PluginNoteAPI.saveCurrentNote())) as SdkResponse<boolean>);
  } catch (error) {
    logWarn('NoteElements', 'saveCurrentNote threw', error);
    return false;
  }
}

export async function modifySelectedTextbox(textBox: TextBox): Promise<void> {
  assertApiSuccess(
    (await announced('modifyLassoText', {kind: 'openNote', page: null}, () => PluginNoteAPI.modifyLassoText(textBox))) as SdkResponse<unknown>,
    'modifyLassoText failed',
  );
}

/** Types a new textbox into the open page. NOTE's own call: it can't carry the textbox's tag. */
export async function typeTextbox({text, rect, style}: StyledTextboxInsert): Promise<void> {
  const {fontPath, ...rest} = style;
  const textBox = {textContentFull: text, textRect: rect, ...rest, ...(fontPath ? {fontPath} : {})};
  assertApiSuccess(
    (await announced('insertText', {kind: 'openNote', page: null}, () => PluginNoteAPI.insertText(textBox))) as SdkResponse<unknown>,
    'Could not put the new textbox on the page.',
  );
}

export async function deleteLassoElements(): Promise<void> {
  assertApiSuccess(
    (await announced('deleteLasso', {kind: 'openNote', page: null}, () => PluginCommAPI.deleteLassoElements())) as SdkResponse<unknown>,
    'Could not delete the selected textboxes.',
  );
}

/** Hides the lasso box after a change; a failure is only logged, under the caller's module. */
export async function hideLassoBox(logModule = 'TextboxActions'): Promise<void> {
  const hideResponse = await PluginCommAPI.setLassoBoxState(2);
  if (!hideResponse?.success) {
    logInfo(logModule, 'setLassoBoxState failed', hideResponse);
  }
}

export async function modifyPageElements(notePath: string, page: number, elements: Element[]): Promise<void> {
  if (elements.length === 0) {
    return;
  }
  const response = await announced('modify', {kind: 'page', notePath, page}, () =>
    PluginFileAPI.modifyElements(notePath, page, elements as unknown as Object[]),
  );
  assertApiSuccess(response as SdkResponse<unknown>, `Could not modify page ${page} elements.`);
}

export async function deletePageElements(notePath: string, page: number, numsInPage: number[]): Promise<void> {
  const uniqueNums = [...new Set(numsInPage)].filter(num => Number.isInteger(num) && num >= 0);
  if (uniqueNums.length === 0) {
    return;
  }
  const response = await announced('delete', {kind: 'page', notePath, page}, () => PluginFileAPI.deleteElements(notePath, page, uniqueNums));
  assertApiSuccess(response as SdkResponse<unknown>, `Could not delete page ${page} elements ${uniqueNums.join(', ')}.`);
}
