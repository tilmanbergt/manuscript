/**
 * The Review while changes of the note are written behind it (technical-design-note-model.md §5.3, §6.3).
 * A change shows at once: the pages it is about get their new text and lose the marks it takes off.
 * Until it is written and such a page is read again, its marks can be seen but not changed; the other
 * pages go on as before. Only a change that gives pages other numbers holds the whole Review, and the
 * card's pages are opened anew after it. When NOTE refuses a change, the pages are as before.
 */
import {useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction} from 'react';
import {forgetPages} from '../../../actions/manuscriptCache';
import {beforeWriting, onNoteChange, shownNow, type NoteEvent} from '../../../actions/note/changeNote';
import {reviewHolds} from '../../../actions/note/noteStore';
import {pageTextOf} from '../../../actions/notesRead';
import {forgetChoices} from '../../../actions/reviewChoices';
import {previewWhileSaving, readPages, type GoneMarks, type PageReview} from '../../../domain/manuscriptPages';
import {createEmptyPreview} from '../../../domain/markerText';
import type {EditMarkerPreview} from '../../../domain/markerTypes';
import {withBackup} from '../../../domain/userMessage';
import type {NoteInfo} from '../../../supernote/noteElements';
import {keepError, type FrameStatus} from '../../../ui/frameStatus';
import type {PageChecks} from '../usePageChecks';

export interface Saving {
  /** Pages whose marks wait: their change is being written, or they are not read again yet. */
  pages: ReadonlySet<number>;
  /** Changes shown but not written. */
  pending: number;
  /** Pages are getting other numbers: the whole Review waits. */
  renumbering: boolean;
  /** Whether a reading of the page counts: not while a change of it waits. Its marks can be changed again then. */
  pageRead: (page: number) => boolean;
}

type Pages = Record<number, PageReview>;

type Options = {
  note: NoteInfo | null;
  setNote: Dispatch<SetStateAction<NoteInfo | null>>;
  /** The pages as read, and as shown. */
  analyses: Pages;
  shown: Pages;
  setAnalyses: Dispatch<SetStateAction<Pages>>;
  setStatus: Dispatch<SetStateAction<FrameStatus | null>>;
  /** Loading or storing something: no page is read behind it. */
  held: boolean;
  checks: PageChecks;
  /** Ends when no page is being read for the user. */
  readingDone: () => Promise<void>;
  /** Pages whose check brings nothing new for the user. */
  expectCheck: (pages: number[]) => void;
  /** Opens the note's pages again, after they got other numbers. */
  openAgain: () => Promise<void>;
};

const NONE: ReadonlySet<number> = new Set();

export function useSaving(options: Options): Saving {
  const [pages, setPages] = useState<ReadonlySet<number>>(NONE);
  const [pending, setPending] = useState(0);
  const [renumbering, setRenumbering] = useState(false);
  const waiting = useRef(new Set<number>());
  /** What was shown of the pages before the changes, for when they are taken back. */
  const before = useRef(new Map<number, PageReview | undefined>());
  /** What went wrong with changes written before the last one of a row. */
  const problems = useRef<string[]>([]);
  const latest = useRef(options);
  latest.current = options;

  const statusOf = (event: NoteEvent): FrameStatus | null => {
    if (event.kind === 'failed') {
      const {message, retry, lost} = event;
      if (problems.current.length === 0 && lost.every(change => change.returned)) {
        // The screen it goes back to says it.
        return null;
      }
      const text = [...problems.current, message].join(' ');
      problems.current = [];
      return {
        kind: 'error',
        text,
        ...(retry
          ? {
              action: {
                label: 'Try again',
                onPress: () => {
                  latest.current.setStatus(null);
                  retry().catch(() => latest.current.setStatus({kind: 'error', text: `${message} Read the page again first.`}));
                },
              },
            }
          : {}),
      };
    }
    if (event.kind === 'shown') {
      return null;
    }
    const {message, backupPath, problem, showPage} = event.done;
    if (event.pending > 0) {
      problems.current.push(...(problem ? [message] : []));
      return null;
    }
    const kind = problem || problems.current.length > 0 ? 'error' : 'result';
    const text = [...problems.current, withBackup(message, backupPath)].filter(Boolean).join(' ');
    problems.current = [];
    return text ? {kind, text, ...(showPage === undefined ? {} : {page: showPage})} : null;
  };

  /** What puts the pages' text as it is shown now into readings. */
  const textShown = (event: NoteEvent, goneOn: (page: number) => GoneMarks) => {
    const elementsOf = shownNow(event.notePath).pages;
    const {note, shown: asSeen} = latest.current;
    return (readings: Pages): Pages => {
      const next = {...readings};
      for (const page of event.pages) {
        const elements = elementsOf.get(page);
        const reading = next[page];
        const added = page >= (note?.pageCount ?? 0);
        if (!elements || (reading?.state !== 'read' && !added)) {
          continue;
        }
        const read = reading?.state === 'read' ? reading.preview : createEmptyPreview();
        const shown = asSeen[page];
        const known = new Map((read.pageText?.textboxes ?? []).map(({numInPage, uuid}) => [numInPage, uuid]));
        // What the marks and comments name their paragraphs by stays with the paragraph.
        const named = elements.map(element => ({...element, uuid: known.get(element.numInPage) ?? `shown:${page}:${element.numInPage}`}));
        const pageText: EditMarkerPreview['pageText'] = pageTextOf(page, named as unknown as Parameters<typeof pageTextOf>[1]);
        next[page] = {state: 'read', preview: previewWhileSaving(read, shown?.state === 'read' ? shown.preview : read, pageText, goneOn(page))};
      }
      return next;
    };
  };

  const follow = (event: NoteEvent) => {
    const {note, analyses, setAnalyses, setNote, setStatus, checks, openAgain, expectCheck} = latest.current;
    if (event.notePath !== note?.notePath) {
      return;
    }
    setPending(event.pending);
    waiting.current = new Set(event.waiting);
    if (event.kind === 'written') {
      forgetChoices(event.notePath, (event.change.marks ?? []).filter(item => item.gone === 'applied').map(item => item.page));
    }
    if (event.kind !== 'failed' && event.change.quiet) {
      if (event.pending === 0) {
        checks.resume();
      }
      return;
    }
    const status = statusOf(event);
    // Something went wrong before: it stays while the next change is written, until that one has a result.
    const say = () => setStatus(current => status ?? keepError(current));
    if (event.renumbered || renumbering) {
      setRenumbering(true);
      if (event.kind !== 'shown') {
        forgetPages(event.notePath, event.pages);
      }
      if (event.pending === 0) {
        before.current.clear();
        void openAgain().finally(() => {
          setPages(NONE);
          setRenumbering(false);
          say();
        });
      }
      return;
    }
    say();
    // Pages added at the end show at once, and go again when they are taken back.
    const known = shownNow(event.notePath);
    const pageCount = known.whole ? known.pages.size : note.pageCount;
    const countPages = () => pageCount !== note.pageCount && setNote({...note, pageCount});
    if (event.kind === 'shown') {
      const {marks = []} = event.change;
      event.pages.forEach(page => before.current.has(page) || before.current.set(page, analyses[page]));
      setAnalyses(textShown(event, page => marks.find(item => item.page === page)?.gone ?? []));
      setPages(current => new Set([...current, ...event.pages.filter(page => analyses[page]?.state === 'read' || page >= note.pageCount)]));
      countPages();
      return;
    }
    const settled = event.pages.filter(page => !waiting.current.has(page));
    forgetPages(event.notePath, settled);
    if (event.kind === 'failed') {
      const old = new Map(before.current);
      const withText = textShown(event, () => []);
      setAnalyses(current => {
        const restored = {...current};
        old.forEach((reading, page) => (reading ? (restored[page] = reading) : delete restored[page]));
        return withText(restored);
      });
      setPages(current => new Set([...current].filter(page => page < pageCount)));
    }
    settled.forEach(page => before.current.delete(page));
    countPages();
    if (event.pending === 0) {
      // Titles and links put right on other pages: those are looked at again, too.
      const others = readPages(analyses).filter(page => page < pageCount && !settled.includes(page) && !reviewHolds(event.notePath, page));
      expectCheck([...settled, ...others]);
      checks.resume();
      checks.enqueue(others.map(page => ({page, mode: 'check'})));
    }
  };
  const followRef = useRef(follow);
  followRef.current = follow;
  useEffect(() => onNoteChange(event => followRef.current(event)), []);

  const {pause} = options.checks;
  useEffect(
    () =>
      beforeWriting(async () => {
        await pause();
        await latest.current.readingDone();
      }),
    [pause],
  );

  // Written pages are read again behind the card, however their check got lost.
  const {checking, enqueue} = options.checks;
  const {held} = options;
  useEffect(() => {
    const unread = pending > 0 || renumbering || held ? [] : [...pages].filter(page => !checking.includes(page));
    if (unread.length > 0) {
      enqueue(unread.map(page => ({page, mode: 'check'})), true);
    }
  }, [checking, enqueue, held, pages, pending, renumbering]);

  const pageRead = useCallback((page: number) => {
    if (waiting.current.has(page)) {
      return false;
    }
    setPages(current => (current.has(page) ? new Set([...current].filter(item => item !== page)) : current));
    return true;
  }, []);

  return {pages, pending, renumbering, pageRead};
}
