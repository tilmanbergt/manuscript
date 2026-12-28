import {formatBlockTag, newBlockId} from '../domain/blockTag';
import {tagEdit} from '../domain/note/edit';
import {blockOn} from '../domain/note/follow';
import type {BlockStatus, OutlineBlock} from '../domain/outlineModel';
import {writeBlockStatus} from '../storage/blockStatusStore';
import {logInfo} from '../utils/log';
import type {NoteChange} from './note/changeNote';
import {readPages} from './note/noteReader';
import {writeEdit} from './note/noteWriter';

/**
 * Setting the status of a block without an id (technical-design-manuscript.md §5.2): its textbox gets
 * the tag with `id`, and the status is kept in the plugin once the note has it.
 */
export function firstStatus(notePath: string, block: OutlineBlock, id: string, status: BlockStatus): NoteChange {
  return {
    notePath,
    failure: 'Could not set the status.',
    quiet: true,
    plan: async on => {
      const pages = await on.pages([block.page]);
      const tagged = tagEdit(pages, blockOn(pages, block), id, formatBlockTag({v: 1, id}));
      return {
        edit: tagged.edit,
        pages,
        finish: async ({backupPath}) => {
          await writeBlockStatus(tagged.id, status);
          return {message: '', backupPath};
        },
      };
    },
  };
}

/**
 * A textbox's block id: the one its tag has, else a new tag `{v: 1, id}` written into its
 * `userData` (the note is saved before, as for every file-API change). The textbox is found again
 * by number and text. Used by a comment or image whose paragraph the
 * user chose (technical-design-comments-images.md §2.2).
 */
export async function ensureBlockId(notePath: string, block: {page: number; numInPage: number; text: string}): Promise<string> {
  const id = newBlockId(new Date());
  const tagged = tagEdit(await readPages(notePath, [block.page]), block, id, formatBlockTag({v: 1, id}));
  if (tagged.edit) {
    await writeEdit(notePath, tagged.edit);
    logInfo('BlockStatus', 'tagged', {page: block.page, num: block.numInPage, id});
  }
  return tagged.id;
}
