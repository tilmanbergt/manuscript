/**
 * The contents in the Review's panel (technical-design-page-workspace.md §1, canvas C15): the
 * linked files and headings of the note (`outlineContents.buildContents`), each with its page and
 * how many edits wait in it; a tap goes to that page. A note without files or headings lists its
 * pages by their first words instead. Pure.
 */
import {buildContents} from '../outlineContents';
import type {OutlineBlock} from '../outlineModel';

export type ContentsLine = {key: string; title: string; depth: number; page: number; edits: number};

export function contentsList(blocks: OutlineBlock[]): ContentsLine[] {
  const contents = buildContents(blocks);
  const byKey = new Map(blocks.map(block => [block.key, block]));
  const lines = contents.flat
    ? []
    : contents.entries.flatMap(entry => {
        const first = entry.section.map(key => byKey.get(key)).find((block): block is OutlineBlock => !!block);
        return first ? [{key: entry.key, title: entry.title, depth: entry.depth, page: first.page, edits: entry.pendingOwn}] : [];
      });
  if (lines.length > 0) {
    return lines;
  }
  // No headings: one line per page, by its first words.
  const pages = new Map<number, OutlineBlock[]>();
  blocks.forEach(block => pages.set(block.page, [...(pages.get(block.page) ?? []), block]));
  return [...pages.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([page, onPage]) => ({
      key: `#page:${page}`,
      title: onPage[0].firstLine,
      depth: 0,
      page,
      edits: onPage.reduce((sum, block) => sum + (block.pendingEdits ?? 0), 0),
    }));
}
