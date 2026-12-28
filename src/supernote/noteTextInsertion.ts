import {PluginFileAPI} from 'sn-plugin-lib';
import {assertBooleanSuccess, withTimeout, type SdkResponse} from './sdkResult';
import {announced} from './noteWrites';
import {insertBuiltElements, textboxBuilder} from './pageElementInsert';
import type {StyledTextboxInsert} from '../domain/textboxInsert';
import {logInfo} from '../utils/log';

/** Adding and removing pages of the note file, and putting textboxes on them. */

const PAGE_TEMPLATE = 'style_white';
const INSERT_PAGE_TIMEOUT_MS = 8000;

/**
 * Writes new textboxes into the note file with one call (`PluginFileAPI.insertElements`), like the other edit
 * steps that write the file. Inserting through the open note instead (`insertText`) was lost when
 * NOTE reloaded the changed file.
 */
export async function insertTextboxesIntoFile(notePath: string, page: number, inserts: StyledTextboxInsert[]): Promise<void> {
  await insertBuiltElements(notePath, page, inserts.map(textboxBuilder), 'Could not put the new text into the note.');
}

/** Inserts one empty page as page `page`. */
async function insertNotePage(notePath: string, page: number): Promise<void> {
  await announced(
    'insertPage',
    {kind: 'pageAdded', notePath, page},
    async () => {
      const result = await withTimeout(
        PluginFileAPI.insertNotePage({notePath, page, template: PAGE_TEMPLATE}),
        INSERT_PAGE_TIMEOUT_MS,
        `Timeout creating page ${page + 1}`,
      );
      logInfo('NoteTextInsertion', 'insertNotePage', {page, result});
      assertBooleanSuccess(result as SdkResponse<boolean>, `Could not create page ${page + 1}.`);
    },
    {kind: 'unknown', notePath},
  );
}

/** Adds `count` empty pages at the end of the note (after `pageCount` pages). */
export async function appendNotePages(notePath: string, pageCount: number, count: number): Promise<void> {
  await insertNotePages(notePath, pageCount, count);
}

/** Inserts `count` empty pages before page `at` (at the note's end: after its last page). */
export async function insertNotePages(notePath: string, at: number, count: number): Promise<void> {
  for (let index = 0; index < count; index++) {
    await insertNotePage(notePath, at + index);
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
