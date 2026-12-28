/**
 * What the Review writes into the note or the plugin folder (technical-design-manuscript.md §4.6,
 * technical-design-mark-dialogue.md §2.7, §5.6, technical-design-comments-images.md §3.3, §5.2):
 * applying the ready changes of all pages or one page, dropping changes and what the thinking pages
 * change, shown at once and written behind (`actions/note/changeNote.ts`, `useSaving.ts`); and the
 * To decide and note actions, which store something and read their page again. These stop the
 * background checks first and are refused while another runs.
 */
import {useCallback} from 'react';
import {dropChange, type DropItem} from '../../../actions/editMarkerDrop';
import {forgetPages} from '../../../actions/manuscriptCache';
import {marksChange} from '../../../actions/markerApply';
import {commitChange, inOrder, type NoteChange} from '../../../actions/note/changeNote';
import {linkMarkFromReview} from '../../../actions/attachMark';
import {confirmPenEditPlace, setPenEditEdges} from '../../../actions/penEditReview';
import {convertSidemark, placePenEditHere} from '../../../actions/sidemarkConvert';
import type {EdgeShift} from '../../../domain/edgeShift';
import type {ManuscriptView, PageReview} from '../../../domain/manuscriptPages';
import type {ToDecideItem} from '../../../domain/marks/toDecide';
import type {SidemarkKind} from '../../../domain/penEditModel';
import {userMessage} from '../../../domain/userMessage';
import {rememberIgnored} from '../../../storage/ignoredMarks';
import type {FrameStatus} from '../../../ui/ScreenFrame';
import type {ReviewOptions} from './useReviewOptions';
import {logWarn} from '../../../utils/log';

export interface ReviewWrites {
  apply: () => void;
  applyPage: (page: number) => void;
  drop: (page: number, items: DropItem[], eraseHandwriting: boolean) => void;
  placeHere: (page: number, id: string) => void;
  /** Pick a mark: these strokes of the page become the text's mark (technical-design-pick-mark-in-review.md §4). */
  linkMark: (page: number, id: string, strokeNums: number[]) => void;
  convert: (page: number, id: string, kind: SidemarkKind) => void;
  writeNote: (page: number, write: () => Promise<void>, failure: string) => void;
  /** Makes a change of the note: shown at once, written behind. Tells whether it could be made. */
  changeNote: (change: NoteChange) => Promise<boolean>;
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
  setStatus: (status: FrameStatus | null) => void;
  stop: () => Promise<void>;
  /** Reads these pages again, keeping the status line. */
  reread: (pages: number[]) => Promise<void>;
  options: Pick<ReviewOptions, 'choose'>;
};

export function useReviewWrites({
  notePath,
  pages,
  view,
  loading,
  busy,
  setBusy,
  setStatus,
  stop,
  reread,
  options,
}: Options): ReviewWrites {
  const changeNote = useCallback(
    async (change: NoteChange): Promise<boolean> => {
      if (loading || busy) {
        return false;
      }
      setBusy(true);
      try {
        await commitChange(change);
        return true;
      } catch (error) {
        logWarn('Manuscript', 'change not made', error);
        setStatus({kind: 'error', text: userMessage(error, change.failure)});
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, loading, setBusy, setStatus],
  );

  /** Applies these plans (one per page). */
  const applyPlans = useCallback(
    (plans: ManuscriptView['plans'], leftForLater: number) => {
      if (plans.length > 0) {
        void changeNote(marksChange(plans, leftForLater));
      }
    },
    [changeNote],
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
      if (review?.state === 'read' && items.length > 0) {
        void changeNote(dropChange(review.preview, items, eraseHandwriting));
      }
    },
    [changeNote, pages],
  );

  /** Stores something about a page's pen edit or marks, then reads the page again. */
  const storeAndReread = useCallback(
    (page: number, write: () => Promise<void>, failure: string | ((error: unknown) => string)) => {
      if (loading || busy) {
        return;
      }
      setBusy(true);
      // It may write a sign or an id on the page: after the changes before it.
      stop()
        .then(() => inOrder(write))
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
