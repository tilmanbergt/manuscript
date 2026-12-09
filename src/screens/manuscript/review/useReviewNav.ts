/**
 * One navigation for both Review modes (technical-design-page-review.md §6): the page shown, the
 * mode (List or Page, remembered), the List's tab and its current item per list, and whether the
 * List was opened by a tap on the page. ‹ Page › turns pages (in the List the new page's first
 * item becomes current); ‹ Change › steps through the changes and To decide items of the read
 * pages in reading order, reading an unread page on the way and then stepping on.
 */
import {useCallback, useEffect, useMemo, useState} from 'react';
import type {Hit} from '../../../domain/pageView/pageViewHits';
import {firstItemOfPage, navItemsOf, nextItem, type NavItem} from '../../../domain/pageView/reviewNav';
import {unreadPages} from '../../../domain/manuscriptPages';
import type {ReviewMode} from '../../../domain/settingsModel';
import {getSettings, updateSettings} from '../../../storage/settingsFile';
import {requestEinkRefresh} from '../../../utils/screenRefresh';
import type {ManuscriptReview} from '../useManuscriptReview';

export type ReviewList = 'text' | 'marks' | 'decide' | 'notes';

export type ReviewNav = {
  mode: ReviewMode;
  page: number;
  pageCount: number;
  /** The List's tab chosen; null: New text when it has changes, else Marks. */
  list: ReviewList | null;
  /** The current change (entry key), To decide item and note (their list keys). */
  changeKey: string | null;
  decideKey: string | null;
  noteKey: string | null;
  fromTap: boolean;
  /** A step waits for this page to be read. */
  readingFor: number | null;
  setMode: (mode: ReviewMode) => void;
  setList: (list: ReviewList) => void;
  select: (list: ReviewList, key: string) => void;
  showPage: (page: number) => void;
  /** A paragraph's page (from the Outline), its first change current once the page is read. */
  showParagraph: (page: number, numInPage: number) => void;
  turnPage: (direction: 1 | -1) => void;
  /** Turns to a page; in the List its first item becomes current. */
  turnTo: (page: number) => void;
  stepChange: (direction: 1 | -1) => void;
  canStep: (direction: 1 | -1) => boolean;
  openHit: (hit: Hit) => void;
  backToPage: () => void;
};

export function useReviewNav(review: ManuscriptReview): ReviewNav {
  const {note, pages, view, readPages} = review;
  const pageCount = note?.pageCount ?? 0;
  const [mode, setModeState] = useState<ReviewMode>(() => getSettings().review.mode);
  const [page, setPage] = useState<number>(note?.currentPage ?? 0);
  const [list, setListState] = useState<ReviewList | null>(null);
  const [changeKey, setChangeKey] = useState<string | null>(null);
  const [decideKey, setDecideKey] = useState<string | null>(null);
  const [noteKey, setNoteKey] = useState<string | null>(null);
  const [fromTap, setFromTap] = useState(false);
  const [pending, setPending] = useState<{direction: 1 | -1; page: number} | null>(null);
  const [target, setTarget] = useState<{page: number; numInPage: number} | null>(null);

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
          textboxUuid: entry.operation.targetTextboxUuid,
          textStart: entry.operation.textStart,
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

  const listOfChange = useCallback(
    (key: string): ReviewList => (view.entries.find(entry => entry.key === key)?.operation.penEditId ? 'text' : 'marks'),
    [view.entries],
  );
  const makeCurrent = useCallback(
    (item: NavItem | null) => {
      if (!item) {
        setChangeKey(null);
        return;
      }
      if (item.list === 'change') {
        setListState(listOfChange(item.key));
        setChangeKey(item.key);
      } else if (item.list === 'decide') {
        setListState('decide');
        setDecideKey(item.key);
      } else {
        setListState('notes');
        setNoteKey(item.key);
      }
    },
    [listOfChange],
  );

  const current = useMemo((): {list: NavItem['list']; key: string} | null => {
    if (list === 'decide') {
      return decideKey ? {list: 'decide', key: decideKey} : null;
    }
    if (list === 'notes') {
      return noteKey ? {list: 'note', key: noteKey} : null;
    }
    return changeKey ? {list: 'change', key: changeKey} : null;
  }, [changeKey, decideKey, list, noteKey]);

  const read = useCallback((at: number) => readPages([at]), [readPages]);

  const showPage = useCallback(
    (at: number) => {
      setPage(at);
      if (unread.includes(at)) {
        read(at);
      }
      requestEinkRefresh();
    },
    [read, unread],
  );

  const turnTo = useCallback(
    (next: number) => {
      showPage(next);
      setFromTap(false);
      if (mode === 'list') {
        makeCurrent(firstItemOfPage(items, next));
      }
    },
    [items, makeCurrent, mode, showPage],
  );
  const turnPage = useCallback(
    (direction: 1 | -1) => {
      const next = Math.min(pageCount - 1, Math.max(0, page + direction));
      if (next !== page) {
        turnTo(next);
      }
    },
    [page, pageCount, turnTo],
  );

  const step = useCallback(
    (direction: 1 | -1) => {
      const next = nextItem(items, current, page, direction, unread);
      if (!next) {
        return;
      }
      if (next.kind === 'read') {
        setPending({direction, page: next.page});
        setPage(next.page);
        read(next.page);
        requestEinkRefresh();
        return;
      }
      setPending(null);
      setPage(next.item.page);
      makeCurrent(next.item);
      requestEinkRefresh();
    },
    [current, items, makeCurrent, page, read, unread],
  );

  // A step that waited for a page goes on once the page is read: to its first item, else onwards.
  const pendingState = pending ? pages[pending.page]?.state : undefined;
  useEffect(() => {
    if (!pending || pendingState === 'reading' || pendingState === 'unread' || pendingState === undefined) {
      return;
    }
    setPending(null);
    const onPage = items.filter(item => item.page === pending.page && item.list !== 'note').sort((a, b) => a.y - b.y);
    const first = pending.direction === 1 ? onPage[0] : onPage[onPage.length - 1];
    if (first) {
      makeCurrent(first);
    } else {
      // Nothing here: step on from this page.
      const next = nextItem(items, null, pending.page + (pending.direction === 1 ? 1 : 0), pending.direction, unread);
      if (next?.kind === 'item') {
        setPage(next.item.page);
        makeCurrent(next.item);
      } else if (next?.kind === 'read') {
        setPending({direction: pending.direction, page: next.page});
        setPage(next.page);
        read(next.page);
      }
    }
    requestEinkRefresh();
  }, [items, makeCurrent, pending, pendingState, read, unread]);

  const showParagraph = useCallback(
    (at: number, numInPage: number) => {
      setFromTap(false);
      setTarget({page: at, numInPage});
      showPage(at);
    },
    [showPage],
  );
  // The paragraph's first change becomes current once its page is read.
  const targetReview = target ? pages[target.page] : undefined;
  useEffect(() => {
    if (!target || targetReview?.state !== 'read') {
      return;
    }
    setTarget(null);
    const uuid = targetReview.preview.pageText?.textboxes.find(item => item.numInPage === target.numInPage)?.uuid;
    const first = view.entries
      .filter(entry => entry.page === target.page && entry.operation.targetTextboxUuid === uuid)
      .map(entry => items.find(item => item.list === 'change' && item.key === entry.key))
      .filter((item): item is NavItem => !!item)
      .sort((a, b) => a.y - b.y)[0];
    // A paragraph without changes: its page, nothing current (nothing unrelated framed).
    makeCurrent(first ?? null);
  }, [items, makeCurrent, target, targetReview, view.entries]);

  const canStep = useCallback(
    (direction: 1 | -1) => nextItem(items, current, page, direction, unread) !== null,
    [current, items, page, unread],
  );

  const setMode = useCallback((next: ReviewMode) => {
    setFromTap(false);
    setModeState(next);
    updateSettings(settings => ({...settings, review: {mode: next}}));
    requestEinkRefresh();
  }, []);

  const openHit = useCallback(
    (hit: Hit) => {
      if (hit.kind === 'change') {
        const entry = view.entries.find(item => item.page === page && item.operation.id === hit.opId);
        if (!entry) {
          return;
        }
        setListState(entry.operation.penEditId ? 'text' : 'marks');
        setChangeKey(entry.key);
      } else if (hit.kind === 'decide') {
        setListState('decide');
        setDecideKey(`${page}:${hit.key}`);
      } else {
        setListState('notes');
        setNoteKey(`${page}:note:${hit.key}`);
      }
      setFromTap(true);
      setModeState('list');
      requestEinkRefresh();
    },
    [page, view.entries],
  );

  const backToPage = useCallback(() => {
    setFromTap(false);
    setModeState('page');
    requestEinkRefresh();
  }, []);

  const select = useCallback((at: ReviewList, key: string) => {
    if (at === 'decide') {
      setDecideKey(key);
    } else if (at === 'notes') {
      setNoteKey(key);
    } else {
      setChangeKey(key);
    }
  }, []);

  return {
    mode,
    page,
    pageCount,
    list,
    changeKey,
    decideKey,
    noteKey,
    fromTap,
    readingFor: pending?.page ?? null,
    setMode,
    setList: setListState,
    select,
    showPage,
    showParagraph,
    turnPage,
    turnTo,
    stepChange: step,
    canStep,
    openHit,
    backToPage,
  };
}
