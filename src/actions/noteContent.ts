import {isNormalTextElement} from '../domain/textboxEditPlan';
import {readPages} from './note/noteReader';

/**
 * Whether the note has any textbox: pages are read one after the other until one has a textbox, so
 * a note with text answers after its first page; an empty note opens the Manuscript card on its
 * Files tab (technical-design-settings-layout-files.md §4).
 */
export async function noteHasTextboxes(notePath: string, pageCount: number): Promise<boolean> {
  for (let page = 0; page < pageCount; page++) {
    const elements = (await readPages(notePath, [page])).get(page) ?? [];
    if (elements.some(isNormalTextElement)) {
      return true;
    }
  }
  return false;
}
