/**
 * Thinking pages (technical-design-thinking-pages.md): named parts after the text, each with links
 * to the sections it is about. Everything is in the note: the page is an aside divider with a number,
 * its text what stands after it, its links tagged link elements, "Archived" the title's status. Built
 * here from the outline's blocks and links, with the names and questions the screens show. Pure.
 */
import type {ScannedLink} from './exportClassification';
import {firstLineOf, type OutlineBlock} from './outlineModel';
import {plural} from './plural';
import {sectionTitle, type TextPlace} from './thinkingLinks';

export type ThinkingSection = {
  /** The linked block's id. */
  to: string;
  title: string;
  /** Where it is; null when the block is no longer in the note. */
  page: number | null;
};

export type ThinkingPage = {
  /** The title's block. */
  block: OutlineBlock;
  number: number;
  /** "T1 · The first steps", as on the page. */
  name: string;
  /** Its first and its last page. */
  page: number;
  lastPage: number;
  archived: boolean;
  sections: ThinkingSection[];
};

/** A thinking page's title on the page: "T1 · The first steps". */
export function thinkingName(number: number, title: string): string {
  return `T${number} · ${title}`;
}

/** The title without its "T1 · ", as it is edited. */
export function thinkingTitle(text: string): string {
  return text.replace(/^T\d+ · /, '');
}

/** The next free number; numbers of pages that are gone in between aren't used again. */
export function nextThinkingNumber(blocks: OutlineBlock[]): number {
  return Math.max(0, ...blocks.map(block => block.thinking ?? 0)) + 1;
}

/** The note's thinking pages, open ones first, each part in note order. */
export function thinkingPages(blocks: OutlineBlock[], links: ScannedLink[], pageCount: number): ThinkingPage[] {
  const parts = blocks.filter(block => block.kind === 'aside');
  const pages = parts.flatMap((block, index): ThinkingPage[] => {
    if (block.thinking === null) {
      return [];
    }
    const next = parts[index + 1];
    const lastPage = Math.max(block.page, (next?.page ?? pageCount) - 1);
    const ids = [...new Set(links.filter(link => link.page >= block.page && link.page <= lastPage).map(link => link.to))];
    return [
      {
        block,
        number: block.thinking,
        name: firstLineOf(block.text),
        page: block.page,
        lastPage,
        archived: block.status === 'final',
        sections: ids.map(to => {
          const target = blocks.find(item => item.tagId === to);
          const own = links.find(link => link.to === to);
          return {to, title: target ? sectionTitle(target.text) : (own?.text ?? '').replace(/ · p\. \d+$/, ''), page: target?.page ?? null};
        }),
      },
    ];
  });
  return [...pages.filter(page => !page.archived), ...pages.filter(page => page.archived)];
}

/** The open thinking pages linked to a block. */
export function pagesAbout(pages: ThinkingPage[], block: OutlineBlock): ThinkingPage[] {
  return pages.filter(page => !page.archived && !!block.tagId && page.sections.some(section => section.to === block.tagId));
}

/** The signs beside the paragraphs of a page: textbox number → "T1" and "+n" for the others. */
export function thinkingSigns(pages: ThinkingPage[], blocks: OutlineBlock[], page: number): Map<number, string[]> {
  const signs = new Map<number, string[]>();
  for (const block of blocks.filter(item => item.page === page)) {
    const about = pagesAbout(pages, block);
    if (about.length > 0) {
      signs.set(block.numInPage, [`T${about[0].number}`, ...(about.length > 1 ? [`+${about.length - 1}`] : [])]);
    }
  }
  return signs;
}

/**
 * The section a comment or a moved paragraph comes from: the heading or file name it stands under;
 * without one, a comment's own paragraph, for a moved paragraph (`leaves`) the one above. Null: none,
 * as for a comment on a thinking page.
 */
export function homeOf(blocks: OutlineBlock[], block: OutlineBlock, leaves: boolean): OutlineBlock | null {
  if (block.aside) {
    return null;
  }
  const at = blocks.findIndex(item => item.key === block.key);
  for (let index = at; index >= 0; index--) {
    if (blocks[index].kind === 'heading' || blocks[index].kind === 'file') {
      return blocks[index];
    }
  }
  return leaves ? blocks[at - 1] ?? null : block;
}

/** A thinking page that isn't there yet: its number and its title on the page. */
export type NewThinkingPage = {number: number; name: string};

/** The page a text would start: named after its section, or by its own first words when it has none. */
export function newThinkingPage(blocks: OutlineBlock[], section: OutlineBlock | null, text: string): NewThinkingPage {
  const number = nextThinkingNumber(blocks);
  return {number, name: thinkingName(number, sectionTitle(section?.text ?? text))};
}

/** What moves to a thinking page. */
export type MovedKind = 'comment' | 'paragraph';

/** The question before a text moves: `place` is where it goes on `target`, null for a new thinking page. */
export function moveQuestion(params: {
  kind: MovedKind;
  from: number;
  target: Pick<ThinkingPage, 'name' | 'lastPage'> | null;
  place: TextPlace | null;
  /** Comments and images that belong to the paragraph and stay where they are. */
  notes: number;
}): string {
  const {kind, from, target, place, notes} = params;
  const page = `page ${from + 1}`;
  const where =
    target === null
      ? 'on a new page at the end of the note'
      : place && 'newPage' in place
      ? `on ${target.name}, on a new page after page ${target.lastPage + 1}, because that page ${
          place.newPage === 'full' ? 'is full' : 'has handwriting or pictures'
        }`
      : `on ${target.name}, below the text there`;
  if (kind === 'comment') {
    return `This text becomes a textbox ${where}. The handwriting of the comment and its sign go from ${page}.`;
  }
  const stays = notes > 0 ? ` Its ${plural(notes, 'comment or image', 'comments and images')} ${notes === 1 ? 'stays' : 'stay'} on ${page}.` : '';
  return `This paragraph goes from ${page}: it will be ${where}. The gap stays until Clean up layout.${stays}`;
}
