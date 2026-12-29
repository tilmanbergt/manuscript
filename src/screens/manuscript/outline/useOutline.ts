/**
 * The note's outline (technical-design-manuscript.md §5, technical-design-page-workspace.md §5):
 * its textboxes as blocks, read with the export scan when the contents, a paragraph or Clean up
 * needs them, their statuses (kept in the plugin) and the edits the Review knows on them. A status
 * change writes at once; a block's first status gives its textbox a block tag. A level change, a
 * heading's new text and Clean up layout are planned and applied with Apply; after every change of the plan the touched
 * pages are checked for what is in the way.
 */
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {firstStatus} from '../../../actions/blockStatus';
import {commitChange, onNoteChange, pendingChanges, whenWritten, type NoteChange} from '../../../actions/note/changeNote';
import {checkOutlineChange, outlineChange, type OutlineCheck} from '../../../actions/outlineChange';
import {withReview} from '../../../domain/note/plans/pageCheck';
import type {CleanupScope} from '../../../domain/cleanupLayout';
import {scanTextBoxes, shownScan} from '../../../actions/textboxScan';
import {newBlockId} from '../../../domain/blockTag';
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
import {placeKey} from '../../../domain/note/follow';
import type {HeadingLevel} from '../../../domain/headingText';
import type {HeadingContext} from '../../../domain/headingRule';
import {legacyHeadingLevel} from '../../../domain/sourceBlocks';
import type {SourceRecord} from '../../../domain/sourceRecord';
import {userMessage} from '../../../domain/userMessage';
import {readBlockStatuses, writeBlockStatus} from '../../../storage/blockStatusStore';
import {getSettings} from '../../../storage/settingsFile';
import type {NoteInfo} from '../../../supernote/noteElements';
import type {FrameStatus} from '../../../ui/frameStatus';
import {perfEvent, timed} from '../../../utils/perf';
import {readNoteEntries} from '../../../actions/notesRead';
import {noteCounts} from '../../../domain/notes/outlineNotes';
import type {PenEditEntry} from '../../../domain/penEditModel';
import {logWarn} from '../../../utils/log';

export interface Outline {
  blocks: OutlineBlock[] | null;
  /** The links of ours read with the blocks (technical-design-thinking-pages.md §4). */
  links: ScannedLink[];
  loading: boolean;
  busy: boolean;
  status: FrameStatus | null;
  /** Puts the message in `status` away. */
  clearStatus: () => void;
  /** While the outline is read or checked. */
  progress: string | null;
  selectedKey: string | null;
  select: (key: string) => void;
  load: () => void;
  /** Forgets the blocks read and the plan; the tab reads them again when it opens (after a Review apply). */
  clear: () => void;
  setStatus: (block: OutlineBlock, status: BlockStatus) => void;
  plan: PlannedChange[];
  planned: PlannedOrder | null;
  /** What the touched pages hold in the way of the plan; null while it is checked or there's no plan. */
  check: OutlineCheck | null;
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
  /** Makes the planned changes: shown at once, written behind. */
  apply: () => void;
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
  const [progress, setProgress] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [plan, setPlan] = useState<PlannedChange[]>([]);
  const [pageCheck, setPageCheck] = useState<OutlineCheck | null>(null);
  const [checking, setChecking] = useState(false);
  /** A change being written gives pages other numbers: the next one waits. */
  const [moving, setMoving] = useState(false);

  const pageCount = note?.pageCount ?? 0;
  const planRef = useRef(plan);
  planRef.current = plan;

  // The note as last read shows at once; pages not checked since the card opened are read, and what
  // is new replaces it unless something is planned (technical-design-manuscript-cache.md §5).
  const scanning = useRef(false);
  /** Counts the card's changes of the note. */
  const changes = useRef(0);
  /** The plan itself is being made: it is done once the change shows. */
  const applying = useRef(false);
  const load = useCallback(() => {
    if (!notePath || loading || scanning.current) {
      return;
    }
    scanning.current = true;
    const cached = shownScan(notePath);
    if (cached) {
      setScanned(cached);
      perfEvent('outline.cacheShown', {blocks: cached.items.length});
    }
    setLoading(!cached);
    setFrameStatus(null);
    setProgress(cached ? 'Checking the outline…' : 'Reading the outline…');
    const reading = Promise.all([
      timed(
        'outline.scan',
        () =>
          whenWritten().then(() =>
            scanTextBoxes({
              notePath,
              currentPage: null,
              scope: 'wholeNote',
              config: getSettings().export.rules,
            }),
          ),
        {pages: pageCount, cached: !!cached},
      ),
      readBlockStatuses(),
      readNoteEntries(notePath).catch(error => {
        logWarn('Outline', 'comments and images not read', error);
        return [];
      }),
    ]);
    const started = changes.current;
    reading
      .then(([scan, stored, entries]) => {
        setStatuses(stored);
        setNoteEntries(entries);
        const ahead = started !== changes.current || pendingChanges(notePath) > 0 ? shownScan(notePath) : null;
        if (ahead) {
          // Changed by the card while it was read: what the card shows is ahead of the reading.
          setScanned(ahead);
          return;
        }
        const read: NoteScan = {items: scan.items, links: scan.links};
        const changed = !cached || JSON.stringify(cached) !== JSON.stringify(read);
        if (changed && cached && planRef.current.length > 0) {
          setFrameStatus({
            kind: 'notice',
            text: 'The note changed since the outline was read. Apply checks every page first.',
          });
          return;
        }
        setScanned(read);
        if (changed && cached) {
          setFrameStatus({kind: 'result', text: 'The note changed: the outline is updated.'});
        }
      })
      .catch(error => {
        logWarn('Outline', 'not read', error);
        setFrameStatus({
          kind: 'error',
          text: userMessage(error, 'Could not read the outline.'),
        });
      })
      .finally(() => {
        scanning.current = false;
        setLoading(false);
        setProgress(null);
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

  // Every change of the plan or the text: which pages it touches, and what is in the way there. What
  // the Review knows of them comes on top, so its reading on doesn't start the check again.
  const check = useMemo(() => pageCheck && withReview(pageCheck, reviewPages), [pageCheck, reviewPages]);
  const latest = useRef({blocks, planned});
  latest.current = {blocks, planned};
  useEffect(() => {
    const {
      blocks: current,
      planned: currentPlan,
    } = latest.current;
    if (!notePath || !current || !currentPlan || plan.length === 0) {
      setPageCheck(null);
      return;
    }
    let alive = true;
    setChecking(true);
    timed('outline.check', () => checkOutlineChange(notePath, current, currentPlan))
      .then(result => alive && setPageCheck(result))
      .catch(error => {
        logWarn('Outline', 'check failed', error);
        if (alive) {
          setPageCheck(null);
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
  }, [items, notePath, pageCount, plan]);

  // A block's new change replaces its earlier one of the same sort: a text, a level and a place go together.
  // A clean up stands alone: it replaces the plan, and any other change replaces a clean up.
  const change = useCallback((next: PlannedChange) => {
    const sort = ({kind}: PlannedChange) => (kind === 'level' || kind === 'text' ? kind : 'place');
    setPlan(current =>
      next.kind === 'cleanup'
        ? [next]
        : [...current.filter(item => item.kind !== 'cleanup' && (item.key !== next.key || sort(item) !== sort(next))), next],
    );
  }, []);

  /** Makes a change of the note; what follows from it on the screen comes with the events below. */
  const commit = useCallback(async (made: NoteChange): Promise<boolean> => {
    setBusy(true);
    try {
      await commitChange(made);
      return true;
    } catch (error) {
      logWarn('Outline', 'change not made', error);
      setFrameStatus({kind: 'error', text: userMessage(error, made.failure)});
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const apply = useCallback(() => {
    if (!notePath || !blocks || !planned || !pageCheck || !check || check.blockers.length > 0 || busy) {
      return;
    }
    setFrameStatus(null);
    applying.current = true;
    void commit(outlineChange(notePath, blocks, plan, pageCheck)).finally(() => {
      applying.current = false;
    });
  }, [blocks, busy, check, commit, notePath, pageCheck, plan, planned]);

  const setStatus = useCallback(
    (block: OutlineBlock, next: BlockStatus) => {
      if (!notePath || busy || block.status === next) {
        return;
      }
      if (block.tagId) {
        const before = statuses;
        setStatuses({...before, [block.tagId]: next});
        writeBlockStatus(block.tagId, next).then(setStatuses, error => {
          logWarn('Outline', 'status not set', error);
          setStatuses(before);
          setFrameStatus({kind: 'error', text: userMessage(error, 'Could not set the status.')});
        });
        return;
      }
      // Kept by the id the textbox gets with it.
      const id = newBlockId(new Date());
      setStatuses(current => ({...current, [id]: next}));
      void commit(firstStatus(notePath, block, id, next));
    },
    [busy, commit, notePath, statuses],
  );

  // The outline is always the note as the card shows it: with every change made, written or taken
  // back it follows, and what is selected or planned stays with its textbox under its new key.
  const shown = useRef(blocks);
  shown.current = blocks;
  useEffect(
    () =>
      onNoteChange(event => {
        if (event.notePath !== notePath) {
          return;
        }
        changes.current += 1;
        setMoving(current => event.pending > 0 && (current || event.renumbered));
        const before = shown.current;
        if (event.kind === 'shown' && applying.current) {
          setPlan([]);
        }
        if (!before) {
          return;
        }
        const scan = shownScan(notePath);
        setScanned(scan);
        if (!scan) {
          return;
        }
        shown.current = buildOutline(scan.items, {}, {});
        const now = new Map(shown.current.map(block => [placeKey(block), block.key]));
        const keys = new Map(
          before.flatMap(block => {
            const place = event.places.get(placeKey(block));
            const key = place && now.get(placeKey(place));
            return key ? [[block.key, key] as const] : [];
          }),
        );
        const follow = (key: string) => keys.get(key) ?? key;
        setSelectedKey(current => current && follow(current));
        setPlan(current =>
          current.map((item): PlannedChange =>
            item.kind === 'cleanup' ? item : item.kind === 'move' ? {...item, key: follow(item.key), before: follow(item.before)} : {...item, key: follow(item.key)},
          ),
        );
      }),
    [notePath],
  );

  return {
    blocks,
    links: scanned?.links ?? NO_LINKS,
    loading,
    busy: busy || moving,
    status,
    clearStatus: useCallback(() => setFrameStatus(null), []),
    progress,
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
  };
}
