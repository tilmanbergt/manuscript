import {parseBlockTag} from '../domain/blockTag';
import {asideStart} from '../domain/noteRegions';
import {readNoteTextboxes} from './linkedFiles';

/**
 * The last page of the note's text: the page before its aside area starts, or the last page when
 * it has none. A file added to a linked note goes after it (technical-design-aside-area.md §3.3).
 */
export async function textEndPage(notePath: string, pageCount: number): Promise<number> {
  const items = await readNoteTextboxes(notePath, pageCount);
  const start = asideStart(items, item => parseBlockTag(item.userData));
  return start === null ? pageCount - 1 : Math.max(0, items[start].page - 1);
}
