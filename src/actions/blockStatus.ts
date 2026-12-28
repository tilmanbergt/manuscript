import {formatBlockTag, newBlockId} from '../domain/blockTag';
import {tagEdit} from '../domain/note/edit';
import type {BlockStatus, OutlineBlock} from '../domain/outlineModel';
import {writeBlockStatus} from '../storage/blockStatusStore';
import {logInfo} from '../utils/log';
import {readPages} from './note/noteReader';
import {writeEdit} from './note/noteWriter';

/**
 * Setting a block's status in the Outline (technical-design-manuscript.md §5.2). A block without a
 * tag gets one first: its textbox is found again by number and text, and the tag is written into
 * its `userData` (the note is saved before, as for every file-API change). Returns the block's id.
 */
export async function setBlockStatus(
  notePath: string,
  block: OutlineBlock,
  status: BlockStatus,
): Promise<{id: string; statuses: Record<string, BlockStatus>}> {
  const id = block.tagId ?? (await ensureBlockId(notePath, block));
  const statuses = await writeBlockStatus(id, status);
  return {id, statuses};
}

/**
 * A textbox's block id: the one its tag has, else a new tag `{v: 1, id}` written into its
 * `userData` (the note is saved before, as for every file-API change). The textbox is found again
 * by number and text. Used by the Outline's status and by a comment or image whose paragraph the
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
