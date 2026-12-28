import {PluginFileAPI, type Rect} from 'sn-plugin-lib';
import {assertBooleanSuccess, withTimeout, type SdkResponse} from './sdkResult';
import {saveNote} from './noteElements';
import {announced} from './noteWrites';
import {insertBuiltElements, textboxBuilder} from './pageElementInsert';
import type {StyledTextboxInsert} from '../domain/textboxInsert';
import {logInfo} from '../utils/log';

export type TextboxInsertInstruction = {
  pageNumber: number;
  text: string;
  rect: Rect;
  fontSize: number;
  fontPath?: string;
  bold?: boolean;
  /** A protected block's placeholder in a linked import: italic and framed. */
  italic?: boolean;
  framed?: boolean;
  /** The block tag of a linked import (technical-design-source-link.md §2.2). */
  userData?: string;
  createPage?: boolean;
};

export type InsertTextboxPagesProgressUpdate = {
  message: string;
};

export type InsertTextboxPagesResult = {
  createdPageCount: number;
  insertedTextboxCount: number;
};

const DEFAULT_TEMPLATE_NAME = 'style_white';
const INSERT_PAGE_TIMEOUT_MS = 8000;
/** A thin frame around a textbox (NOTE's first frame style). */
const FRAME_STYLE_LINE = 1;

/** The textbox of an import instruction: left-aligned, framed for a protected block. */
function importedTextbox(instruction: TextboxInsertInstruction): StyledTextboxInsert {
  return {
    text: instruction.text,
    rect: instruction.rect,
    userData: instruction.userData,
    style: {
      fontSize: instruction.fontSize,
      fontPath: instruction.fontPath || null,
      textAlign: 0,
      textBold: instruction.bold ? 1 : 0,
      textItalics: instruction.italic ? 1 : 0,
      textFrameWidthType: 0,
      textFrameStyle: instruction.framed ? FRAME_STYLE_LINE : 0,
      textEditable: 0,
    },
  };
}

/* -----------------------------
   main API
----------------------------- */

export async function insertTextboxPages(params: {
  notePath: string;
  currentPage: number;
  pages: TextboxInsertInstruction[];
  templateName?: string;
  onProgress?: (update: InsertTextboxPagesProgressUpdate) => void;
}): Promise<InsertTextboxPagesResult> {
  const templateName = params.templateName ?? DEFAULT_TEMPLATE_NAME;

  const pagesToCreate = params.pages.filter(p => p.createPage !== false);

  params.onProgress?.({ message: 'Saving current note...' });
  await saveNote('inserting the text');

  /* -----------------------------
     page creation
  ----------------------------- */
  for (const [index, page] of pagesToCreate.entries()) {
    params.onProgress?.({
      message: `Creating page ${index + 1} of ${pagesToCreate.length}…`,
    });

    await insertNotePage(params.notePath, page.pageNumber, templateName);
  }

  /* -----------------------------
     textbox + heading insertion
  ----------------------------- */
  let insertedCount = 0;

  for (const [index, instruction] of params.pages.entries()) {
    params.onProgress?.({
      message: `Inserting textbox ${index + 1} of ${params.pages.length} (page ${instruction.pageNumber + 1})…`,
    });

    await insertBuiltElements(
      params.notePath,
      instruction.pageNumber,
      [textboxBuilder(importedTextbox(instruction))],
      `Could not insert textbox ${index + 1} of ${params.pages.length} on page ${instruction.pageNumber + 1}.`,
    );
    insertedCount += 1;
  }

  /* -----------------------------
     final save
  ----------------------------- */
  params.onProgress?.({ message: 'Saving final note...' });
  await saveNote('finishing the insertion');

  return {
    createdPageCount: pagesToCreate.length,
    insertedTextboxCount: insertedCount,
  };
}

/**
 * Writes new textboxes into the note file (`PluginFileAPI.insertElements`), like the other edit
 * steps that write the file. Inserting through the open note instead (`insertText`) was lost when
 * NOTE reloaded the changed file.
 */
export async function insertTextboxesIntoFile(notePath: string, page: number, inserts: StyledTextboxInsert[]): Promise<void> {
  for (const insert of inserts) {
    await insertBuiltElements(notePath, page, [textboxBuilder(insert)], 'Could not put the new paragraph into the note.');
  }
}

/** Inserts one empty page as page `page`. */
async function insertNotePage(notePath: string, page: number, template: string): Promise<void> {
  await announced(
    'insertPage',
    {kind: 'pageAdded', notePath, page},
    async () => {
      const result = await withTimeout(
        PluginFileAPI.insertNotePage({notePath, page, template}),
        INSERT_PAGE_TIMEOUT_MS,
        `Timeout creating page ${page + 1}`,
      );
      logInfo('NoteTextInsertion', 'insertNotePage', {page, result});
      assertBooleanSuccess(result as SdkResponse<boolean>, `Could not create page ${page + 1}.`);
    },
    {kind: 'unknown', notePath},
  );
}

/** Adds `count` empty pages at the end of the note (after `pageCount` pages), with the default template. */
export async function appendNotePages(notePath: string, pageCount: number, count: number): Promise<void> {
  await insertNotePages(notePath, pageCount, count);
}

/** Inserts `count` empty pages before page `at` (at the note's end: after its last page). */
export async function insertNotePages(notePath: string, at: number, count: number): Promise<void> {
  for (let index = 0; index < count; index++) {
    await insertNotePage(notePath, at + index, DEFAULT_TEMPLATE_NAME);
  }
}

/** Removes these pages, the highest first, so the others keep their numbers until removed. */
export async function removeNotePages(notePath: string, pages: number[]): Promise<void> {
  for (const page of [...pages].sort((a, b) => b - a)) {
    await announced(
      'removePage',
      {kind: 'pageRemoved', notePath, page},
      async () => {
        const result = await withTimeout(
          PluginFileAPI.removeNotePage(notePath, page),
          INSERT_PAGE_TIMEOUT_MS,
          `Timeout removing page ${page + 1}`,
        );
        logInfo('NoteTextInsertion', 'removeNotePage', {page, result});
        assertBooleanSuccess(result as SdkResponse<boolean>, `Could not remove page ${page + 1}.`);
      },
      {kind: 'unknown', notePath},
    );
  }
}
