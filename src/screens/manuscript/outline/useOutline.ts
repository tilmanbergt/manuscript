/**
 * The note's outline (technical-design-manuscript.md §5, technical-design-page-workspace.md §5):
 * its textboxes as blocks, read with the export scan when the contents, a paragraph or Clean up
 * needs them, their statuses (kept in the plugin) and the edits the Review knows on them. A status
 * change writes at once; a block's first status gives its textbox a block tag. A level change, a
 * heading's new text and Clean up layout are planned and applied with Apply; after every change of the plan the touched
 * pages are checked for what is in the way.
 */
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {setBlockStatus} from '../../../actions/blockStatus';
import {cachedOutline, forgetOutline, rememberOutline} from '../../../actions/manuscriptCache';
import {applyCleanup, checkCleanup, type CleanupCheck} from '../../../actions/cleanupApply';
import {
  applyOutlinePlan,
  checkRebuild,
  type RebuildCheck,
} from '../../../actions/outlineApply';
import type {CleanupScope} from '../../../domain/cleanupLayout';
import {scanTextBoxes} from '../../../actions/textboxScan';
import {formatBlockTag} from '../../../domain/blockTag';
import type {NoteScan, ScannedLink} from '../../../domain/exportClassification';
import {unreadPages, type PageReview} from '../../../domain/manuscriptPages';
import {
  buildOutline,
  type BlockStatus,
  type OutlineBlock,
} from '../../../domain/outlineModel';
import {
  CLEANUP_KEY,
  plannedOrder,
  undoFor,
  undoLast,
  type MoveTarget,
  type PlannedChange,
  type PlannedOrder,
} from '../../../domain/outlinePlan';
import type {HeadingLevel} from '../../../domain/headingText';
import type {HeadingContext} from '../../../domain/headingRule';
import {legacyHeadingLevel} from '../../../domain/sourceBlocks';
import type {SourceRecord} from '../../../domain/sourceRecord';
import {userMessage, withBackup} from '../../../domain/userMessage';
import {readBlockStatuses} from '../../../storage/blockStatusStore';
import {getSettings} from '../../../storage/settingsFile';
import type {NoteInfo} from '../../../supernote/noteElements';
import type {FrameStatus} from '../../../ui/ScreenFrame';
import {perfEvent, timed} from '../../../utils/perf';
import {readNoteEntries} from '../../../actions/notesRead';
import {noteCounts} from '../../../domain/notes/outlineNotes';
import type {PenEditEntry} from '../../../domain/penEditModel';

export interface Outline {
  blocks: OutlineBlock[] | null;
  /** The links of ours read with the blocks (technical-design-thinking-pages.md §4). */
  links: ScannedLink[];
  loading: boolean;
  busy: boolean;
  status: FrameStatus | null;
  selectedKey: string | null;
  select: (key: string) => void;
  load: () => void;
  /** Forgets the blocks read and the plan; the tab reads them again when it opens (after a Review apply). */
  clear: () => void;
  setStatus: (block: OutlineBlock, status: BlockStatus) => void;
  plan: PlannedChange[];
  planned: PlannedOrder | null;
  /** What the touched pages hold in the way of the plan; null while it is checked or there's no plan. */
  check: RebuildCheck | CleanupCheck | null;
  checking: boolean;
  move: (key: string, before: MoveTarget) => void;
  /** Plans a heading level (0: a paragraph); with its subheadings shifting along, or alone. */
  setLevel: (key: string, level: 0 | HeadingLevel, withSubheadings: boolean) => void;
  /** Plans a heading's new text, without `#`s. */
  setText: (key: string, text: string) => void;
  setAside: (key: string) => void;
  remove: (key: string) => void;
  /** Plans Clean up layout of the whole note or one file (technical-design-settings-layout-files.md §2). */
  cleanUp: (scope: CleanupScope) => void;
  /** Forgets what is planned for a block, or only its change of one kind. */
  undo: (key: string, kind?: PlannedChange['kind']) => void;
  undoLastChange: () => void;
  apply: () => void;
  /** True once the plan was applied, until the next change is planned. */
  applied: boolean;
}

const NO_LINKS: ScannedLink[] = [];

export function useOutline(
  note: NoteInfo | null,
  pages: Record<number, PageReview>,
  /** The linked files' records: headings of notes linked before keep their level by them. */
  records: SourceRecord[] = [],
): Outline {
  const notePath = note?.notePath ?? null;
  const [scanned, setScanned] = useState<NoteScan | null>(null);
  const items = scanned?.items ?? null;
  const [statuses, setStatuses] = useState<Record<string, BlockStatus>>({});
  // The note's comments and images from the pen-edit index: counted per block, no page read.
  const [noteEntries, setNoteEntries] = useState<PenEditEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setFrameStatus] = useState<FrameStatus | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlannedChange[]>([]);
  const [check, setCheck] = useState<RebuildCheck | CleanupCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [applied, setApplied] = useState(false);

  const pageCount = note?.pageCount ?? 0;
  const planRef = useRef(plan);
  planRef.current = plan;

  // A scan cached for this note shows at once and is checked by scanning again; the new scan
  // replaces it unless something is planned (technical-design-manuscript-cache.md §5).
  const scanning = useRef(false);
  const load = useCallback(() => {
    if (!notePath || loading || scanning.current) {
      return;
    }
    scanning.current = true;
    const cached = cachedOutline(notePath, pageCount);
    if (cached) {
      setScanned(cached);
      perfEvent('outline.cacheShown', {blocks: cached.items.length});
    }
    setLoading(!cached);
    setFrameStatus({text: cached ? 'Checking the outline…' : 'Reading the outline…'});
    Promise.all([
      timed(
        'outline.scan',
        () =>
          scanTextBoxes({
            notePath,
            currentPage: null,
            scope: 'wholeNote',
            config: getSettings().export.rules,
          }),
        {pages: pageCount, cached: !!cached},
      ),
      readBlockStatuses(),
      readNoteEntries(notePath).catch(error => {
        console.warn('[Outline] comments and images not read', String(error));
        return [];
      }),
    ])
      .then(([scan, stored, entries]) => {
        const read: NoteScan = {items: scan.items, links: scan.links};
        rememberOutline(notePath, pageCount, read);
        setStatuses(stored);
        setNoteEntries(entries);
        const changed = !cached || JSON.stringify(cached) !== JSON.stringify(read);
        if (changed && cached && planRef.current.length > 0) {
          setFrameStatus({
            text: 'The note changed since the outline was read. Apply checks every page first.',
          });
          return;
        }
        setScanned(read);
        setFrameStatus(changed && cached ? {text: 'The note changed: the outline is updated.'} : null);
      })
      .catch(error => {
        console.warn('[Outline] not read', String(error));
        setFrameStatus({
          kind: 'error',
          text: userMessage(error, 'Could not read the outline.'),
        });
      })
      .finally(() => {
        scanning.current = false;
        setLoading(false);
      });
  }, [loading, notePath, pageCount]);

  // The heading rule's context: the default level, and records made before headings kept their #s.
  const headingContext = useMemo<HeadingContext>(() => {
    const bySource = new Map(records.map(record => [record.sourceId, record]));
    return {
      defaultLevel: getSettings().outline.defaultHeadingLevel,
      recordLevel: tag =>
        legacyHeadingLevel(tag.s && Number.isInteger(tag.i) ? bySource.get(tag.s)?.blocks[tag.i as number] : undefined),
    };
  }, [records]);

  const blocks = useMemo(() => {
    if (!items) {
      return null;
    }
    const built = buildOutline(items, statuses, pages, headingContext);
    const counts = noteCounts(built, noteEntries);
    return counts.size === 0 ? built : built.map(block => (counts.has(block.key) ? {...block, notes: counts.get(block.key)} : block));
  }, [headingContext, items, noteEntries, pages, statuses]);
  const planned = useMemo(
    () => (blocks && plan.length > 0 ? plannedOrder(blocks, plan) : null),
    [blocks, plan],
  );

  // The Review's knowledge of the pages: edits waiting on each, and pages not read yet.
  const reviewPages = useMemo(() => {
    const pendingByPage = new Map<number, number>();
    for (const [page, review] of Object.entries(pages)) {
      if (review.state === 'read') {
        pendingByPage.set(Number(page), review.preview.changes.length);
      }
    }
    return {pendingByPage, unread: unreadPages(pageCount, pages)};
  }, [pageCount, pages]);

  // Every change of the plan, or of what the Review knows: which pages it touches, and what is in
  // the way there. Pen text being recognized doesn't count, so it doesn't read the pages again.
  const latest = useRef({blocks, planned, reviewPages});
  latest.current = {blocks, planned, reviewPages};
  const checkKey = planned
    ? JSON.stringify([
        plan,
        items?.length,
        [...reviewPages.pendingByPage],
        reviewPages.unread,
      ])
    : '';
  useEffect(() => {
    const {
      blocks: current,
      planned: currentPlan,
      reviewPages: currentPages,
    } = latest.current;
    if (!notePath || !current || !currentPlan || !checkKey) {
      setCheck(null);
      return;
    }
    let alive = true;
    setChecking(true);
    timed<RebuildCheck | CleanupCheck>('outline.check', () =>
      currentPlan.cleanup
        ? checkCleanup(notePath, pageCount, current, currentPlan, currentPages)
        : checkRebuild(notePath, pageCount, current, currentPlan, currentPages),
    )
      .then(result => alive && setCheck(result))
      .catch(error => {
        console.warn('[Outline] check failed', String(error));
        if (alive) {
          setCheck(null);
          setFrameStatus({
            kind: 'error',
            text: userMessage(
              error,
              'Could not check the pages for the changes.',
            ),
          });
        }
      })
      .finally(() => alive && setChecking(false));
    return () => {
      alive = false;
    };
  }, [checkKey, notePath, pageCount]);

  // A block's new change replaces its earlier one of the same sort: a text, a level and a place go together.
  // A clean up stands alone: it replaces the plan, and any other change replaces a clean up. A new
  // plan after an apply starts a new round.
  const change = useCallback((next: PlannedChange) => {
    const sort = ({kind}: PlannedChange) => (kind === 'level' || kind === 'text' ? kind : 'place');
    setApplied(false);
    setPlan(current =>
      next.kind === 'cleanup'
        ? [next]
        : [...current.filter(item => item.kind !== 'cleanup' && (item.key !== next.key || sort(item) !== sort(next))), next],
    );
  }, []);

  const apply = useCallback(() => {
    if (
      !notePath ||
      !blocks ||
      !planned ||
      !check ||
      check.blockers.length > 0 ||
      busy
    ) {
      return;
    }
    setBusy(true);
    timed(
      'outline.apply',
      () => {
        const progress = (message: string) => setFrameStatus({text: message});
        return 'kind' in check
          ? applyCleanup(notePath, pageCount, blocks, check, progress)
          : applyOutlinePlan(notePath, pageCount, blocks, planned, check, progress);
      },
      {changes: plan.length},
    )
      .then(result => {
        forgetOutline(notePath);
        setApplied(true);
        setPlan([]);
        setScanned(null);
        setFrameStatus({
          text: withBackup(result.message, result.backupPath),
        });
      })
      .catch(error => {
        console.warn('[Outline] apply failed', String(error));
        setFrameStatus({
          kind: 'error',
          text: userMessage(error, 'The changes could not be applied.'),
        });
      })
      .finally(() => setBusy(false));
  }, [blocks, busy, check, notePath, pageCount, plan.length, planned]);

  const setStatus = useCallback(
    (block: OutlineBlock, next: BlockStatus) => {
      if (!notePath || busy || block.status === next) {
        return;
      }
      setBusy(true);
      setBlockStatus(notePath, block, next)
        .then(({id, statuses: stored}) => {
          setStatuses(stored);
          if (!block.tagId) {
            // The cached scan doesn't know the new tag: the next opening scans again.
            forgetOutline(notePath);
            // The textbox carries its new tag now: the block's key becomes its id.
            setScanned(
              current =>
                current && {
                  ...current,
                  items: current.items.map(item =>
                    item.page === block.page && item.numInPage === block.numInPage
                      ? {...item, userData: formatBlockTag({v: 1, id})}
                      : item,
                  ),
                },
            );
            setSelectedKey(id);
          }
        })
        .catch(error => {
          console.warn('[Outline] status not set', String(error));
          setFrameStatus({
            kind: 'error',
            text: userMessage(error, 'Could not set the status.'),
          });
        })
        .finally(() => setBusy(false));
    },
    [busy, notePath],
  );

  return {
    blocks,
    links: scanned?.links ?? NO_LINKS,
    loading,
    busy,
    status,
    selectedKey,
    select: setSelectedKey,
    load,
    clear: useCallback(() => {
      setScanned(null);
      setPlan([]);
    }, []),
    setStatus,
    plan,
    planned,
    check,
    checking,
    move: useCallback(
      (key: string, before: MoveTarget) => change({kind: 'move', key, before}),
      [change],
    ),
    setLevel: useCallback(
      (key: string, level: 0 | HeadingLevel, withSubheadings: boolean) =>
        change({kind: 'level', key, level, withSubheadings}),
      [change],
    ),
    setText: useCallback(
      (key: string, text: string) => change({kind: 'text', key, text}),
      [change],
    ),
    setAside: useCallback(
      (key: string) => change({kind: 'aside', key}),
      [change],
    ),
    remove: useCallback(
      (key: string) => change({kind: 'delete', key}),
      [change],
    ),
    cleanUp: useCallback(
      (scope: CleanupScope) => change({kind: 'cleanup', key: CLEANUP_KEY, scope}),
      [change],
    ),
    undo: useCallback(
      (key: string, kind?: PlannedChange['kind']) => setPlan(current => undoFor(current, key, kind)),
      [],
    ),
    undoLastChange: useCallback(
      () => setPlan(current => undoLast(current)),
      [],
    ),
    apply,
    applied,
  };
}
