import {formatBlockTag, newBlockId, parseBlockTag} from '../domain/blockTag';
import type {BlockStatus, OutlineBlock} from '../domain/outlineModel';
import {isNormalTextElement} from '../domain/textboxEditPlan';
import {writeBlockStatus} from '../storage/blockStatusStore';
import {modifyPageElements, readPageElements, saveNote} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {logInfo} from '../utils/log';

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
  await saveNote('marking a block');
  const elements = await readPageElements(notePath, block.page);
  try {
    const textbox = elements.find(
      element =>
        isNormalTextElement(element) &&
        element.numInPage === block.numInPage &&
        (element.textBox.textContentFull ?? '').trim() === block.text.trim(),
    );
    if (!textbox) {
      throw new Error('This textbox changed since it was read. Read the page again.');
    }
    const existing = parseBlockTag(textbox.userData)?.id;
    if (existing) {
      return existing;
    }
    const id = newBlockId(new Date());
    textbox.userData = formatBlockTag({v: 1, id});
    await modifyPageElements(notePath, block.page, [textbox]);
    logInfo('BlockStatus', 'tagged', {page: block.page, num: block.numInPage, id});
    return id;
  } finally {
    await recycleElements(elements);
  }
}
