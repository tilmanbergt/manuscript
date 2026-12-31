/**
 * Where typing starts, what the typing screen shows around it, and what it waits for
 * (technical-design-typing-screen.md §3.1, §4.1). Pure.
 */
import {headingLevelOf} from './headingText';
import type {EditMarkerPreview} from './markerTypes';
import {splitIntoSentenceCandidates} from './textSplitting';
import {startTyped, type TypedText} from './typedText';
import type {OutlineBlock} from './outlineModel';
import type {Hit} from './pageView/pageViewHits';

export type TypingStart =
  /** In a paragraph, with new ones after it. */
  | {kind: 'in'; block: OutlineBlock}
  /** New paragraphs right after a textbox: under a heading, under the page's last paragraph. */
  | {kind: 'after'; block: OutlineBlock}
  /** On a page without text. */
  | {kind: 'page'; page: number};

export const pageOfStart = (start: TypingStart): number => (start.kind === 'page' ? start.page : start.block.page);

export const typedAtStart = (start: TypingStart): TypedText => startTyped(start.kind === 'in' ? start.block.text : '');

/** Typing at a block: a paragraph's own text, new text under anything else; null where no text belongs. */
export function startAt(block: OutlineBlock): TypingStart | null {
  if (block.kind === 'aside') {
    return null;
  }
  return {kind: block.kind === 'paragraph' && !block.placeholder ? 'in' : 'after', block};
}

/** Typing under a page's last text, or on the page when it has none; null where no text belongs. */
export function startAtEnd(blocks: OutlineBlock[], page: number): TypingStart | null {
  const last = blocks.filter(block => block.page === page).at(-1);
  if (!last) {
    return {kind: 'page', page};
  }
  return last.kind === 'aside' ? null : {kind: 'after', block: last};
}

export type TypingSurroundings = {
  /** The heading, file name or thinking page the text belongs to. */
  section: string | null;
  /** How the paragraph before it in the section ends; null right under the heading. */
  before: string | null;
  /** What comes after it in the note. */
  next: {page: number; lines: string[]} | null;
};

/** The text's last sentence, "… " before it when there is more. */
export function lastSentenceOf(text: string): string {
  const sentences = splitIntoSentenceCandidates(text);
  return `${sentences.length > 1 ? '… ' : ''}${sentences.at(-1) ?? ''}`;
}

export function surroundingsOf(blocks: OutlineBlock[], start: TypingStart): TypingSurroundings {
  const own = start.kind === 'page' ? -1 : blocks.findIndex(block => block.key === start.block.key);
  const later = blocks.findIndex(block => block.page > pageOfStart(start));
  const after = own >= 0 ? own + 1 : later >= 0 ? later : blocks.length;
  const above = blocks.slice(0, start.kind === 'in' ? after - 1 : after);
  const sectionAt = Math.max(-1, ...above.flatMap((block, index) => (block.kind !== 'paragraph' ? [index] : [])));
  const next = blocks[after];
  // The set-aside area is no continuation of the text.
  const follows = next && (next.kind !== 'aside' || start.kind !== 'page' && start.block.aside) ? next : null;
  const following = follows && follows.kind !== 'paragraph' ? blocks[after + 1] : undefined;
  return {
    section: above[sectionAt]?.text ?? null,
    before: above.length > sectionAt + 1 ? lastSentenceOf(above[above.length - 1].text) : null,
    next: follows && {
      page: follows.page,
      lines: [follows.text, ...(following?.kind === 'paragraph' ? [following.text] : [])],
    },
  };
}

/** The last heading typed in this text; null for none. */
export const lastHeadingIn = (text: string): string | null =>
  text.split('\n').filter(line => headingLevelOf(line) > 0).at(-1)?.trim() ?? null;

/** What typing waits for: the first open edit from the start down, where it is, and the link there. */
export type TypingWait = {text: string; open: Hit; go: string};

/**
 * Edits on the paragraph or below it on the page have to be applied or dropped first: their marks would no longer
 * be where the text is. Edits above it and comments don't matter.
 */
export function editInTheWay({changes, toDecide, pageText}: EditMarkerPreview, start: TypingStart): TypingWait | null {
  const top = start.kind === 'page' ? 0 : start.block.rect.top;
  const own = start.kind === 'page' ? null : start.block.numInPage;
  const topOf = new Map((pageText?.textboxes ?? []).map(({numInPage, rect}) => [numInPage, rect.top]));
  const wait = (name: string, on: boolean, open: Hit, go = name): TypingWait => ({
    text: `You can type here once ${name} ${start.kind === 'page' ? 'on this page' : on ? 'here' : 'below it on the page'} is applied or dropped.`,
    open,
    go: `Go to ${go} ›`,
  });
  for (const change of changes) {
    // A new paragraph written above the page's first text names no textbox.
    const at = topOf.get(change.numInPage) ?? (change.kind === 'newParagraph' ? -1 : top);
    if (start.kind === 'page' || at >= top) {
      const number = change.owner?.number;
      return wait(number ? `edit ${number}` : 'the edit', change.numInPage === own, {kind: 'change', opId: change.id});
    }
  }
  const open = toDecide.find(item => item.kind !== 'noParagraph' && item.rect && item.rect.bottom > top);
  return open ? wait(`“${open.summary}” under To decide`, false, {kind: 'decide', key: open.key}, 'it') : null;
}
