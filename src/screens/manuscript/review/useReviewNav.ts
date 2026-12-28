/**
 * The Review's navigation (technical-design-page-workspace.md §4.2): the page shown and what the
 * panel shows (its subject; null = closed). ‹ Page › turns pages, ‹ Edits › goes to the previous
 * or next page with changes or To decide items, reading an unread page on the way and going on
 * when it has none. The panel's ‹ › step through the page's items top to bottom; › on the last
 * one goes on to the next page with edits and opens its first item. A page turn closes the panel.
 */
import {useCallback, useEffect, useMemo, useState} from 'react';
import type {Hit} from '../../../domain/pageView/pageViewHits';
import {navItemsOf, pageWithEdits, stepOnPage, topItemOfPage, type NavItem, type NavList} from '../../../domain/pageView/reviewNav';
import {onNoteChange} from '../../../actions/note/changeNote';
import {unreadPages} from '../../../domain/manuscriptPages';
import {placeKey} from '../../../domain/note/follow';
import {requestEinkRefresh} from '../../../utils/screenRefresh';
import type {ManuscriptReview} from '../useManuscriptReview';

/**
 * What the panel shows: a change, a To decide item or a note (by its key in the review's lists),
 * a paragraph (by its place: page and number on the page, which stay when its block key changes)
 * or the contents.
 */
export type Subject =
  | {kind: NavList; key: string}
  /** `opened`: where it was when its panel opened, once it has another number. */
  | {kind: 'paragraph'; page: number; numInPage: number; opened?: string}
  | {kind: 'contents'};

/** One string per subject, for effects that run when it changes. */
export const subjectKey = (subject: Subject | null): string | null =>
  !subject ? null : subject.kind === 'paragraph' ? `paragraph:${subject.opened ?? placeKey(subject)}` : subject.kind === 'contents' ? 'contents' : subject.key;

const isItem = (subject: Subject | null): subject is {kind: NavList; key: string} =>
  !!subject && subject.kind !== 'paragraph' && subject.kind !== 'contents';

export type ReviewNav = {
  page: number;
  pageCount: number;
  subject: Subject | null;
  /** ‹ Edits › waits for this page to be read. */
  readingFor: number | null;
  open: (subject: Subject | null) => void;
  /** A tap on the page: what it hit, on the page shown. */
  openHit: (hit: Hit) => void;
  close: () => void;
  showPage: (page: number) => void;
  turnPage: (direction: 1 | -1) => void;
  turnTo: (page: number) => void;
  /** ‹ Edits ›: the previous or next page with changes or To decide items. */
  stepEdits: (direction: 1 | -1) => void;
  canStepEdits: (direction: 1 | -1) => boolean;
  /** The panel's ‹ ›: the page's previous or next item; past the last, the next page with edits. */
  stepItem: (direction: 1 | -1) => void;
  canStepItem: (direction: 1 | -1) => boolean;
};

export function useReviewNav(review: ManuscriptReview): ReviewNav {
  const {note, pages, view, readPages} = review;
  const pageCount = note?.pageCount ?? 0;
  const [page, setPage] = useState<number>(note?.currentPage ?? 0);
  const [subject, setSubject] = useState<Subject | null>(null);
  // ‹ Edits › waiting for a page to be read; `open`: open its first item once there.
  const [pending, setPending] = useState<{direction: 1 | -1; page: number; open: boolean} | null>(null);

  // The note opens on its current page once it is known.
  const currentPage = note?.currentPage;
  useEffect(() => {
    if (currentPage !== undefined) {
      setPage(currentPage);
    }
  }, [currentPage, note?.notePath]);

  const items = useMemo<NavItem[]>(
    () =>
      navItemsOf(
        view.entries.map(entry => ({
          key: entry.key,
          page: entry.page,
          textboxUuid: entry.change.uuid,
          textStart: entry.change.textStart,
        })),
        view.toDecide.map(entry => ({key: entry.key, page: entry.page, rect: entry.item.rect})),
        view.notes.map(entry => ({key: entry.key, page: entry.page, rect: entry.row.rect})),
        (at, uuid) => {
          const reviewed = pages[at];
          const textbox =
            reviewed?.state === 'read' ? reviewed.preview.pageText?.textboxes.find(item => item.uuid === uuid) : undefined;
          return textbox ? {top: textbox.rect.top, bottom: textbox.rect.bottom, length: textbox.text.length} : null;
        },
      ),
    [pages, view],
  );
  const unread = useMemo(() => unreadPages(pageCount, pages), [pageCount, pages]);

  // The subject goes when its item does (dropped, applied, read again without it).
  useEffect(() => {
    if (isItem(subject) && !items.some(item => item.key === subject.key)) {
      setSubject(null);
    }
  }, [items, subject]);

  // A paragraph's panel stays with it when a change of the note gives it another number.
  const notePath = note?.notePath;
  useEffect(
    () =>
      onNoteChange(event => {
        if (event.notePath === notePath) {
          setSubject(current => {
            if (current?.kind !== 'paragraph') {
              return current;
            }
            const was = placeKey(current);
            const place = event.places.get(was);
            return place && placeKey(place) !== was ? {...current, page: place.page, numInPage: place.numInPage, opened: current.opened ?? was} : current;
          });
        }
      }),
    [notePath],
  );
  // The page shown was one a change added, and it is taken back.
  useEffect(() => {
    if (pageCount > 0 && page >= pageCount) {
      setPage(pageCount - 1);
      setSubject(null);
    }
  }, [page, pageCount]);

  const read = useCallback((at: number) => readPages([at]), [readPages]);
  const subjectOf = (item: NavItem | null): Subject | null => (item ? {kind: item.list, key: item.key} : null);

  const showPage = useCallback(
    (at: number) => {
      setPage(at);
      setSubject(null);
      if (unread.includes(at)) {
        read(at);
      }
      requestEinkRefresh();
    },
    [read, unread],
  );

  const turnTo = useCallback((next: number) => showPage(next), [showPage]);
  const turnPage = useCallback(
    (direction: 1 | -1) => {
      const next = Math.min(pageCount - 1, Math.max(0, page + direction));
      if (next !== page) {
        turnTo(next);
      }
    },
    [page, pageCount, turnTo],
  );

  /** Goes to the next page with edits from `from`; with `open`, its first item opens. */
  const goToEdits = useCallback(
    (from: number, direction: 1 | -1, open: boolean) => {
      const next = pageWithEdits(items, from, direction, unread);
      if (!next) {
        return;
      }
      if (next.kind === 'read') {
        setPending({direction, page: next.page, open});
        setPage(next.page);
        setSubject(null);
        read(next.page);
        requestEinkRefresh();
        return;
      }
      setPending(null);
      showPage(next.page);
      if (open) {
        setSubject(subjectOf(topItemOfPage(items, next.page)));
      }
    },
    [items, read, showPage, unread],
  );

  const stepEdits = useCallback((direction: 1 | -1) => goToEdits(page, direction, false), [goToEdits, page]);

  // ‹ Edits › that waited for a page goes on once the page is read: it stays when the page has
  // changes or To decide items, else it goes on from there.
  const pendingState = pending ? pages[pending.page]?.state : undefined;
  useEffect(() => {
    if (!pending || pendingState === 'reading' || pendingState === 'unread' || pendingState === undefined) {
      return;
    }
    setPending(null);
    if (items.some(item => item.page === pending.page && item.list !== 'note')) {
      showPage(pending.page);
      if (pending.open) {
        setSubject(subjectOf(topItemOfPage(items, pending.page)));
      }
      return;
    }
    goToEdits(pending.page, pending.direction, pending.open);
  }, [goToEdits, items, pending, pendingState, showPage]);

  const canStepEdits = useCallback(
    (direction: 1 | -1) => pageWithEdits(items, page, direction, unread) !== null,
    [items, page, unread],
  );

  const stepItem = useCallback(
    (direction: 1 | -1) => {
      if (!isItem(subject)) {
        return;
      }
      const next = stepOnPage(items, subject.key, direction);
      if (next) {
        setSubject(subjectOf(next));
        requestEinkRefresh();
      } else if (direction === 1) {
        goToEdits(page, 1, true);
      }
    },
    [goToEdits, items, page, subject],
  );
  const canStepItem = useCallback(
    (direction: 1 | -1) =>
      isItem(subject) && (stepOnPage(items, subject.key, direction) !== null || (direction === 1 && canStepEdits(1))),
    [canStepEdits, items, subject],
  );

  const open = useCallback((next: Subject | null) => {
    setSubject(next);
    requestEinkRefresh();
  }, []);

  const openHit = useCallback(
    (hit: Hit) => {
      if (hit.kind === 'change') {
        const entry = view.entries.find(item => item.page === page && item.change.id === hit.opId);
        if (entry) {
          open({kind: 'change', key: entry.key});
        }
      } else if (hit.kind === 'decide') {
        open({kind: 'decide', key: `${page}:${hit.key}`});
      } else {
        open({kind: 'note', key: `${page}:note:${hit.key}`});
      }
    },
    [open, page, view.entries],
  );

  const close = useCallback(() => open(null), [open]);

  return {
    page,
    pageCount,
    subject,
    readingFor: pending?.page ?? null,
    open,
    openHit,
    close,
    showPage,
    turnPage,
    turnTo,
    stepEdits,
    canStepEdits,
    stepItem,
    canStepItem,
  };
}
