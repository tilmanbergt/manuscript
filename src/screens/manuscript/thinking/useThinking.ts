/**
 * The note's thinking pages for the Review and the Thinking tab (technical-design-thinking-pages.md
 * §3, §5.5): built from the outline, which is read in the background so the signs come without a tap.
 * Every change shows at once and is written behind the card (the Review's `changeNote`).
 */
import {useCallback, useEffect, useMemo} from 'react';
import {inOrder, type NoteChange} from '../../../actions/note/changeNote';
import {syncLinks} from '../../../actions/ownElements';
import {checkThinkingPlace, thinkingLink, thinkingMove, type MoveSource} from '../../../actions/thinkingPages';
import type {OutlineBlock} from '../../../domain/outlineModel';
import {linkTargets, planLinks, type TextPlace} from '../../../domain/thinkingLinks';
import {
  homeOf,
  newThinkingPage,
  pagesAbout,
  thinkingPages,
  thinkingSigns,
  type NewThinkingPage,
  type ThinkingPage,
} from '../../../domain/thinkingPages';
import type {Outline} from '../outline/useOutline';
import type {ManuscriptReview} from '../useManuscriptReview';
import {logWarn} from '../../../utils/log';

export interface Thinking {
  /** Open ones first; empty while the outline is read. */
  pages: ThinkingPage[];
  open: ThinkingPage[];
  /** The outline is known, so what is offered here is right. */
  ready: boolean;
  busy: boolean;
  /** The signs beside a page's textboxes: number → "T1", "+1". */
  signs: (page: number) => Map<number, string[]>;
  about: (block: OutlineBlock) => ThinkingPage[];
  /** The page this text would start. `place`: the paragraph itself, or the comment's. */
  newPage: (source: MoveSource, place: OutlineBlock | null) => NewThinkingPage;
  /** The page about this section or paragraph. */
  newPageAbout: (block: OutlineBlock) => NewThinkingPage;
  /** Where the text would go on an existing page. */
  placeFor: (source: MoveSource, target: ThinkingPage) => Promise<TextPlace>;
  /** Moves a text to a thinking page (null: a new one). `place` as in `newPage`. */
  move: (source: MoveSource, place: OutlineBlock | null, from: number, target: ThinkingPage | null, onDone: () => void) => void;
  /** Makes an empty page about a section. */
  make: (block: OutlineBlock) => void;
  link: (block: OutlineBlock, target: ThinkingPage) => void;
  setArchived: (page: ThinkingPage, archived: boolean) => void;
  goTo: (page: ThinkingPage) => void;
}

/** The outline waits this long after the Review's own reading, so it never competes with it. */
const READ_DELAY_MS = 1500;
const NO_BLOCKS: OutlineBlock[] = [];

const homeFor = (blocks: OutlineBlock[], source: MoveSource, place: OutlineBlock | null) =>
  place ? homeOf(blocks, place, source.kind === 'paragraph') : null;

export function useThinking({
  review,
  outline,
  onGoToPage,
}: {
  review: ManuscriptReview;
  outline: Outline;
  /** Closes the card and shows a page of the note in NOTE. */
  onGoToPage: (page: number) => void;
}): Thinking {
  const {note, changeNote} = review;
  const {load, loading, links, setStatus} = outline;
  const notePath = note?.notePath ?? null;
  const pageCount = note?.pageCount ?? 0;
  const blocks = outline.blocks ?? NO_BLOCKS;
  const ready = outline.blocks !== null;

  const idle = !!notePath && !review.loading && !review.busy && review.checking.length === 0;
  const wanted = idle && !ready && !loading && outline.status?.kind !== 'error';
  useEffect(() => {
    if (!wanted) {
      return;
    }
    const timer = setTimeout(load, READ_DELAY_MS);
    return () => clearTimeout(timer);
  }, [load, notePath, wanted]);

  const pages = useMemo(() => thinkingPages(blocks, links, pageCount), [blocks, links, pageCount]);
  const open = useMemo(() => pages.filter(page => !page.archived), [pages]);
  const signs = useCallback((page: number) => thinkingSigns(pages, blocks, page), [blocks, pages]);

  const run = (change: NoteChange) => {
    void changeNote(change);
  };

  const goTo = (page: ThinkingPage) => {
    const wrong = planLinks(links, linkTargets(blocks.map(block => ({id: block.tagId, text: block.text, page: block.page}))));
    if (!notePath || wrong.length === 0) {
      onGoToPage(page.page);
      return;
    }
    // Pages moved in NOTE since: the links lead to their sections again before they are seen.
    inOrder(() => syncLinks(notePath))
      .catch(error => logWarn('Thinking', 'links not put right', error))
      .finally(() => onGoToPage(page.page));
  };

  const newPage = (source: MoveSource, place: OutlineBlock | null) =>
    newThinkingPage(blocks, homeFor(blocks, source, place), source.kind === 'comment' ? source.text : source.block.text);
  // Linked to the paragraph itself, but named after the section it is in.
  const newPageAbout = (block: OutlineBlock) => newThinkingPage(blocks, homeOf(blocks, block, false), block.text);

  return {
    pages,
    open,
    ready,
    busy: review.busy || review.loading || outline.busy,
    signs,
    about: block => pagesAbout(pages, block),
    newPage,
    newPageAbout,
    placeFor: (source, target) => checkThinkingPlace(notePath ?? '', source, target),
    move: (source, place, from, target, onDone) => {
      const home = homeFor(blocks, source, place);
      const request = {notePath: notePath ?? '', pageCount, target: target ?? newPage(source, place), source, home};
      void changeNote(thinkingMove(request, from)).then(made => made && onDone());
    },
    make: block => run(thinkingMove({notePath: notePath ?? '', pageCount, target: newPageAbout(block), source: null, home: block}, block.page)),
    link: (block, target) => run(thinkingLink({notePath: notePath ?? '', pageCount, target, source: null, home: block})),
    setArchived: (page, archived) => setStatus(page.block, archived ? 'final' : 'open'),
    goTo,
  };
}
