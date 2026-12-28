/**
 * What the Review writes into the note or the plugin folder (technical-design-manuscript.md §4.6,
 * technical-design-mark-dialogue.md §2.7, §5.6, technical-design-comments-images.md §3.3, §5.2):
 * applying the ready changes of all pages or one page (backup first if Settings asks), dropping changes, and the
 * To decide and note actions that store something and read their page again. Each one stops the
 * background checks first and is refused while another runs.
 */
import {useCallback} from 'react';
import {dropItems, type DropItem} from '../../../actions/editMarkerDrop';
import {forgetPages} from '../../../actions/manuscriptCache';
import {applyMarkerPlans} from '../../../actions/markerApply';
import {linkMarkFromReview} from '../../../actions/attachMark';
import {confirmPenEditPlace, setPenEditEdges} from '../../../actions/penEditReview';
import {convertSidemark, placePenEditHere} from '../../../actions/sidemarkConvert';
import type {EdgeShift} from '../../../domain/edgeShift';
import type {ManuscriptView, PageReview} from '../../../domain/manuscriptPages';
import type {ToDecideItem} from '../../../domain/marks/toDecide';
import type {SidemarkKind} from '../../../domain/penEditModel';
import {userMessage, withBackup} from '../../../domain/userMessage';
import {rememberIgnored} from '../../../storage/ignoredMarks';
import type {FrameStatus} from '../../../ui/ScreenFrame';
import {timed} from '../../../utils/perf';
import type {ReviewOptions} from './useReviewOptions';
import {logWarn} from '../../../utils/log';

/** What a write says when it is done; `problem`: the change is there, but not everything went well. */
export type NoteWriteResult = {message: string; problem: boolean};

/** A write that changes the note beyond its page: pages may come, text may go. */
export type NoteWrite = {
  /** The pages it writes that are there before, the one shown first. */
  pages: number[];
  write: (onProgress: (message: string) => void) => Promise<NoteWriteResult>;
  failure: string;
  /** Runs after it, also when it failed on the way: what was read of the note is old. */
  onDone: () => void;
};

export interface ReviewWrites {
  apply: () => void;
  applyPage: (page: number) => void;
  drop: (page: number, items: DropItem[], eraseHandwriting: boolean) => void;
  placeHere: (page: number, id: string) => void;
  /** Pick a mark: these strokes of the page become the text's mark (technical-design-pick-mark-in-review.md §4). */
  linkMark: (page: number, id: string, strokeNums: number[]) => void;
  convert: (page: number, id: string, kind: SidemarkKind) => void;
  writeNote: (page: number, write: () => Promise<void>, failure: string) => void;
  /** Runs a write that changes the note beyond its page, then reads the note again (thinking pages). */
  changeNote: (change: NoteWrite) => void;
  here: (page: number, item: ToDecideItem, edges: EdgeShift | null, option?: number) => void;
  ignore: (page: number, item: ToDecideItem) => void;
}

type Options = {
  notePath: () => string | null;
  pages: Record<number, PageReview>;
  view: ManuscriptView;
  loading: boolean;
  /** A write runs (set here, read by the other parts of the Review). */
  busy: boolean;
  setBusy: (busy: boolean) => void;
  /** An apply was done on these pages: the card writes the linked files and forgets the outline. */
  onApplied: (pages: number[]) => void;
  setStatus: (status: FrameStatus | null) => void;
  stop: () => Promise<void>;
  /** Reads these pages again, keeping the status line. */
  reread: (pages: number[]) => Promise<void>;
  /** After an apply: the applied pages read again, the others checked in the background. */
  afterApply: (applied: number[]) => Promise<void>;
  /** After a change of the note: these pages read again, others only where something was written. */
  afterChange: (changed: number[]) => Promise<void>;
  options: Pick<ReviewOptions, 'choose'>;
};

export function useReviewWrites({
  notePath,
  pages,
  view,
  loading,
  busy,
  setBusy,
  onApplied,
  setStatus,
  stop,
  reread,
  afterApply,
  afterChange,
  options,
}: Options): ReviewWrites {
  /** Applies these plans (one per page), after a backup if Settings asks; the card stays open and reads the pages again. */
  const applyPlans = useCallback(
    (plans: ManuscriptView['plans'], leftForLater: number) => {
      if (plans.length === 0 || loading || busy) {
        return;
      }
      setBusy(true);
      const appliedPages = plans.map(plan => plan.page);
      const path = notePath();
      const edits = plans.reduce((sum, plan) => sum + plan.changes.length, 0);
      stop()
        .then(() =>
          timed(
            'review.apply',
            () =>
              applyMarkerPlans(plans, {
                onProgress: update => setStatus({text: update.message}),
                leftForLater,
              }),
            {pages: appliedPages.length, edits},
          ),
        )
        .then(async result => {
          if (path) {
            forgetPages(path, appliedPages);
          }
          // The Review stays as it is: the pages are read again and the next can be applied.
          onApplied(appliedPages);
          setStatus({text: withBackup(result.message, result.backupPath)});
          await afterApply(appliedPages);
        })
        .catch(error => {
          logWarn('Manuscript', 'apply failed', error);
          setStatus({kind: 'error', text: userMessage(error, 'The changes could not be applied.')});
        })
        .finally(() => setBusy(false));
    },
    [afterApply, busy, loading, notePath, onApplied, setBusy, setStatus, stop],
  );

  const apply = useCallback(() => applyPlans(view.plans, view.pendingCount), [applyPlans, view]);

  const applyPage = useCallback(
    (page: number) => {
      const review = pages[page];
      applyPlans(
        view.plans.filter(plan => plan.page === page),
        review?.state === 'read' ? review.preview.pendingCount : 0,
      );
    },
    [applyPlans, pages, view.plans],
  );

  const drop = useCallback(
    (page: number, items: DropItem[], eraseHandwriting: boolean) => {
      const review = pages[page];
      if (review?.state !== 'read' || loading || busy || items.length === 0) {
        return;
      }
      setBusy(true);
      setStatus({text: 'Dropping…'});
      stop()
        .then(() =>
          timed('review.drop', () => dropItems(review.preview, items, eraseHandwriting), {
            page,
            items: items.length,
          }),
        )
        .then(async result => {
          setStatus({text: result.message});
          forgetPages(review.preview.base?.notePath ?? notePath() ?? '', [page]);
          await reread([page]);
        })
        .catch(error => {
          logWarn('Manuscript', 'drop failed', error);
          setStatus({kind: 'error', text: userMessage(error, 'Could not drop them from the page.')});
        })
        .finally(() => setBusy(false));
    },
    [busy, loading, notePath, pages, reread, setBusy, setStatus, stop],
  );

  /** Stores something about a page's pen edit or marks, then reads the page again. */
  const storeAndReread = useCallback(
    (page: number, write: () => Promise<void>, failure: string | ((error: unknown) => string)) => {
      if (loading || busy) {
        return;
      }
      setBusy(true);
      stop()
        .then(write)
        .then(async () => {
          forgetPages(notePath() ?? '', [page]);
          await reread([page]);
        })
        .catch(error => {
          logWarn('Manuscript', 'not stored', error);
          setStatus({kind: 'error', text: typeof failure === 'string' ? failure : failure(error)});
        })
        .finally(() => setBusy(false));
    },
    [busy, loading, notePath, reread, setBusy, setStatus, stop],
  );

  const changeNote = useCallback(
    ({pages: written, write, failure, onDone}: NoteWrite) => {
      if (loading || busy) {
        return;
      }
      setBusy(true);
      stop()
        .then(() => write(text => setStatus({text})))
        .then(
          (result): FrameStatus => ({kind: result.problem ? 'error' : 'info', text: result.message}),
          (error): FrameStatus => {
            logWarn('Manuscript', 'note not changed', error);
            return {kind: 'error', text: userMessage(error, failure)};
          },
        )
        .then(async status => {
          forgetPages(notePath() ?? '', written);
          onDone();
          await afterChange(written);
          setStatus(status);
        })
        .catch(error => {
          logWarn('Manuscript', 'not read after a change', error);
          setStatus({kind: 'error', text: userMessage(error, 'Could not read this note.')});
        })
        .finally(() => setBusy(false));
    },
    [afterChange, busy, loading, notePath, setBusy, setStatus, stop],
  );

  const placeHere = useCallback(
    (page: number, id: string) =>
      storeAndReread(page, () => placePenEditHere(id), 'Could not store "Insert right here". Please try again.'),
    [storeAndReread],
  );

  const linkMark = useCallback(
    (page: number, id: string, strokeNums: number[]) =>
      storeAndReread(page, () => linkMarkFromReview(id, strokeNums), error => userMessage(error, 'Could not link the mark. Please try again.')),
    [storeAndReread],
  );

  const convert = useCallback(
    (page: number, id: string, kind: SidemarkKind) =>
      storeAndReread(page, () => convertSidemark(id, kind), 'Could not change the sign on the page. Please try again.'),
    [storeAndReread],
  );

  const {choose} = options;
  const here = useCallback(
    (page: number, item: ToDecideItem, edges: EdgeShift | null, option?: number) => {
      const penId = item.penEditId;
      if (penId) {
        storeAndReread(
          page,
          async () => {
            await setPenEditEdges(penId, edges);
            await confirmPenEditPlace(penId);
          },
          'Could not store the place. Please try again.',
        );
        return;
      }
      const change = option === undefined ? null : item.options?.[option]?.change;
      if (change && option !== undefined) {
        choose(page, item.key, option, change.id, edges);
      }
    },
    [choose, storeAndReread],
  );

  const ignore = useCallback(
    (page: number, item: ToDecideItem) => {
      const path = notePath();
      const key = item.ignore;
      if (path && key) {
        storeAndReread(page, () => rememberIgnored(path, page, key), 'Could not remember Ignore. Please try again.');
      }
    },
    [notePath, storeAndReread],
  );

  return {apply, applyPage, drop, placeHere, linkMark, convert, writeNote: storeAndReread, changeNote, here, ignore};
}
