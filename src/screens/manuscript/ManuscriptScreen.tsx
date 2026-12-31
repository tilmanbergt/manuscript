/**
 * The Manuscript card (technical-design-manuscript.md §6; canvas row "Manuscript"): one card for
 * the whole note, with four tabs (technical-design-page-workspace.md §1). Review: the page as it
 * will read, with its changes, To decide, a paragraph's status and level, and the contents.
 * Thinking (technical-design-thinking-pages.md §3): the note's thinking pages with their sections.
 * Files (technical-design-settings-layout-files.md §4): the linked files, Import and Export DOCX as
 * sub-screens; an empty note opens here. Settings: structure, layout with Clean up layout, export
 * rules, calibration, diagnostics. Edits first, then structure: a page with edits waiting can't be
 * rebuilt, and Settings' button leads to the Review of that page. After an import the card starts
 * over, so everything is read from the changed note.
 *
 * A note with linked text files (technical-design-linked-files.md §3) names them in the header.
 * They follow every change of the text, unless the Files tab's setting is off; with no edits waiting
 * but files differing from the note, the button is Update file. Protected blocks deleted on the page
 * are asked about above the tabs before they leave their files.
 *
 * The buttons at the bottom and their labels are `domain/footerButtons.ts`, the message above them
 * `cardStatus.ts` (technical-design-bottom-strip.md).
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {plural} from '../../domain/plural';
import {userMessage} from '../../domain/userMessage';
import {onNoteChange} from '../../actions/note/changeNote';
import {footerButtons, type FooterButton} from '../../domain/footerButtons';
import {blockName} from '../../domain/sourceBlocks';
import {sourceFileName} from '../../domain/sourceRecord';
import CountTabs from '../../ui/CountTabs';
import PillButton from '../../ui/PillButton';
import {useBusyAction} from '../../ui/useBusyAction';
import {jumpToNotePage} from '../../supernote/noteElements';
import ScreenFrame, {type FrameButton, type FramePrimary} from '../../ui/ScreenFrame';
import {COLORS, FONT, SPACING} from '../../ui/theme';
import {noteHasTextboxes} from '../../actions/noteContent';
import {runHousekeepingOnce} from '../../actions/housekeeping';
import {getSettings, updateSettings} from '../../storage/settingsFile';
import {putCheatSheetOnPage} from '../../actions/cheatSheet';
import {CHEAT_SHEET} from '../../ui/generated/markImages';
import ExportScreen from '../export/ExportScreen';
import ImportScreen from '../import/ImportScreen';
import UrlImportScreen from '../import/UrlImportScreen';
import type {Downloaded} from '../../actions/urlImport';
import FilesTab from './files/FilesTab';
import SettingsScreen, {type SettingsTab} from './settings/SettingsScreen';
import ReviewTab, {reviewContext} from './review/ReviewTab';
import {useManuscriptReview} from './useManuscriptReview';
import {useOutline} from './outline/useOutline';
import ThinkingTab from './thinking/ThinkingTab';
import {useThinking} from './thinking/useThinking';
import TypingScreen from './typing/TypingScreen';
import {useTyping} from './typing/useTyping';
import {useLinkedFiles, type LinkedFiles} from './useLinkedFiles';
import ReviewNavBar from './review/ReviewNavBar';
import {useReviewNav} from './review/useReviewNav';
import {fileNotices, joined, messageOf, type CardMessage} from './cardStatus';
import {useClosing} from './useClosing';
import {logWarn} from '../../utils/log';

type Tab = 'review' | 'thinking' | 'files' | 'settings';

interface Props {
  onClose: () => void;
  /** The pen edit whose mark was just selected (Select mark): shown first. */
  focusPenEditId?: string | null;
}

/** The card; after an import it starts over on the Files tab with the import's message. */
const HOUSEKEEPING_DELAY_MS = 3000;

export default function ManuscriptScreen(props: Props): React.JSX.Element {
  const [round, setRound] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <ManuscriptCard
      key={round}
      {...props}
      focusPenEditId={round === 0 ? props.focusPenEditId : null}
      initialTab={round === 0 ? undefined : 'files'}
      notice={notice}
      onNoticeGone={() => setNotice(null)}
      onImported={message => {
        setNotice(message);
        setRound(current => current + 1);
      }}
    />
  );
}

interface CardProps extends Props {
  initialTab?: Tab;
  /** An import's result, for the status line. */
  notice: string | null;
  onNoticeGone: () => void;
  onImported: (message: string | null) => void;
}

function ManuscriptCard({
  onClose,
  focusPenEditId = null,
  initialTab,
  notice,
  onNoticeGone,
  onImported,
}: CardProps): React.JSX.Element {
  const review = useManuscriptReview();
  const nav = useReviewNav(review);
  const source = useLinkedFiles(review.note, !review.loading);
  const records = useMemo(
    () => source.note?.files.map(file => file.record) ?? [],
    [source.note],
  );
  const outline = useOutline(review.note, review.pages, records);
  const [view, setView] = useState<'card' | 'import' | 'url' | 'export'>('card');
  // The file Import from URL just saved; the Import screen names where it came from.
  const [downloaded, setDownloaded] = useState<Downloaded | null>(null);
  const firstStart = useRef(!getSettings().onboarding.seen);
  const markOnboardingSeen = useCallback(() => {
    updateSettings(settings => ({...settings, onboarding: {seen: true}}));
  }, []);
  // "Put cheat sheet on this page" in Getting started (technical-design-release-readiness.md §6.2).
  const cheatSheet = useBusyAction();
  const {run: runCheatSheet, setStatus: setCheatSheetStatus} = cheatSheet;
  const putCheatSheet = useCallback(() => {
    runCheatSheet('Putting the cheat sheet on the page…', () => putCheatSheetOnPage(CHEAT_SHEET.uri.replace(/^data:image\/png;base64,/, '')), {
      fallback: '',
      errorText: () => 'The cheat sheet could not be put on the page or saved to EXPORT.',
      log: ['CheatSheet', 'failed'],
      onDone: result => setCheatSheetStatus({kind: result.placed ? 'notice' : 'error', text: result.message}),
    });
  }, [runCheatSheet, setCheatSheetStatus]);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('layout');
  const [importFolder, setImportFolder] = useState(false);
  const [tab, setTabState] = useState<Tab>(initialTab ?? 'review');
  // An empty note opens on Files, unless a tab was chosen meanwhile.
  const tabChosen = useRef(!!initialTab || !!focusPenEditId);
  const setTab = useCallback((next: Tab) => {
    tabChosen.current = true;
    setTabState(next);
  }, []);
  const notePath = review.note?.notePath ?? null;
  const pageCount = review.note?.pageCount ?? 0;
  useEffect(() => {
    if (!notePath || tabChosen.current) {
      return;
    }
    noteHasTextboxes(notePath, pageCount)
      .then(has => {
        if (!has && !tabChosen.current) {
          setTabState('files');
        }
      })
      .catch(error => logWarn('Manuscript', 'note content not read', error));
  }, [notePath, pageCount]);
  // Housekeeping (technical-design-housekeeping.md) waits until the first list is shown, so it
  // never competes with the first page read; it runs once per JS context.
  const firstListShown = !review.loading;
  useEffect(() => {
    if (!firstListShown) {
      return;
    }
    const timer = setTimeout(() => {
      runHousekeepingOnce().catch(error => logWarn('Housekeeping', 'not run', error));
    }, HOUSEKEEPING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [firstListShown]);
  const openSettings = useCallback(
    (at: SettingsTab) => {
      setSettingsTab(at);
      setTab('settings');
      setView('card');
    },
    [setTab],
  );
  const [reviewBlocked, setReviewBlocked] = useState(false);
  /** The open panel's width: the status line stops there. */
  const [panelWidth, setPanelWidth] = useState(0);
  /** Texts put away about something that still holds: said once while the card is open. */
  const [told, setTold] = useState<ReadonlySet<string>>(new Set());
  // Turning the page or changing the tab puts away the message shown until then; an error stays.
  const lastMessage = useRef<CardMessage | null>(null);
  const messageNow = useRef<CardMessage | null>(null);
  useEffect(() => {
    const message = lastMessage.current;
    if (message && message.status.kind !== 'error' && !message.staysOnTurn) {
      message.forget();
    }
  }, [nav.page, tab]);
  // After the effect above, which looks at the message shown before the turn.
  useEffect(() => {
    lastMessage.current = messageNow.current;
  });
  const [jumpError, setJumpError] = useState<string | null>(null);
  const closing = useClosing(review.note?.notePath ?? null, source.whenFollowed, onClose);
  const {leave} = closing;
  const close = useCallback(() => {
    // What is going on is told on the card.
    setView('card');
    leave();
  }, [leave]);
  // Go to a page: NOTE shows it, and the card closes so it can be seen.
  const goToPage = useCallback(
    (page: number) => {
      setJumpError(null);
      leave(() =>
        jumpToNotePage(page).catch((error: unknown) => {
          setJumpError(userMessage(error, `Could not go to page ${page + 1}.`));
          throw error;
        }),
      );
    },
    [leave],
  );
  const onBlockedChange = useCallback(
    (blocked: boolean) => setReviewBlocked(blocked),
    [],
  );
  // The linked files follow once the last change waiting is written.
  const sourceNow = useRef(source);
  sourceNow.current = source;
  const textWritten = useRef(false);
  const openPath = review.note?.notePath;
  useEffect(
    () =>
      onNoteChange(event => {
        if (event.notePath !== openPath) {
          return;
        }
        const files = sourceNow.current;
        if (event.kind === 'shown' && files.status?.kind !== 'error') {
          // What became of the files after the change before.
          files.clearStatus();
        }
        textWritten.current ||= event.kind === 'written' && !event.change.quiet;
        if (event.pending === 0 && textWritten.current) {
          textWritten.current = false;
          sourceNow.current.follow();
        }
      }),
    [openPath],
  );

  const thinking = useThinking({
    review,
    outline,
    onGoToPage: goToPage,
  });

  const typing = useTyping(review, outline);
  if (typing.session) {
    return <TypingScreen key={typing.session.id} typing={typing} session={typing.session} />;
  }

  if (view === 'import') {
    return (
      <ImportScreen
        wholeFolder={importFolder}
        downloaded={downloaded}
        onClose={close}
        onOpenLayout={() => openSettings('layout')}
        onBack={(imported, message) => {
          setDownloaded(null);
          return imported ? onImported(message) : setView('card');
        }}
      />
    );
  }

  if (view === 'url') {
    return (
      <UrlImportScreen
        onClose={close}
        onBack={() => setView('card')}
        onDownloaded={file => {
          setDownloaded(file);
          setImportFolder(false);
          setView('import');
        }}
      />
    );
  }

  if (view === 'export') {
    return <ExportScreen onClose={close} onBack={() => setView('card')} onOpenRules={() => openSettings('export')} />;
  }

  const {view: changes, loading, busy} = review;
  const reviewPage = (page: number) => {
    nav.showPage(page);
    setTab('review');
  };
  // The page the Review shows: Apply applies its edits (technical-design-mark-dialogue.md §5.6).
  const shownPage = nav.page;
  const files = filesLabel(source);
  const editsOn = (outline.check?.blockers ?? []).find(blocker => blocker.kind === 'edits' || blocker.kind === 'unread') ?? null;
  const buttons = footerButtons({
    tab,
    shownPage,
    readyPages: changes.plans.map(plan => plan.page),
    readyCount: changes.readyCount,
    files: source.toWrite.map(file => ({
      name: sourceFileName(file.record),
      changedBlocks: file.diff.changedBlocks,
      isNew: file.state === 'new',
    })),
    indexStale: source.indexStale,
    added: source.added,
    filesBusy: source.busy,
    plan: {count: outline.plan.length, cleanup: !!outline.planned?.cleanup, editsOn: editsOn?.page ?? null},
  });
  const does = (button: FooterButton): Pick<FramePrimary, 'onPress' | 'disabled' | 'busy'> => {
    switch (button.kind) {
      case 'updateFiles':
        return {onPress: source.write, disabled: loading || source.finding || !!source.confirm, busy: source.busy};
      case 'applyPage':
        return {onPress: () => review.applyPage(button.page), disabled: loading || reviewBlocked, busy};
      case 'nextEdits':
        return {onPress: () => nav.turnTo(button.page), disabled: loading || reviewBlocked};
      case 'applyAll':
        return {onPress: review.apply, disabled: changes.plans.length === 0 || loading || reviewBlocked, busy};
      case 'goToPage':
        return {onPress: () => reviewPage(button.page)};
      case 'applyPlan':
        return {onPress: outline.apply, disabled: outline.checking || !outline.check || outline.check.blockers.length > 0, busy: outline.busy};
    }
  };
  const {primary: main, secondary: second} = buttons;
  const primary: FramePrimary | undefined = main ? {label: main.label, accessibilityLabel: main.spoken, busyLabel: main.busyLabel, ...does(main)} : undefined;
  const secondary = ((): FrameButton | undefined => {
    if (!second) {
      return undefined;
    }
    const {onPress, disabled, busy: running} = does(second);
    return {label: second.label, accessibilityLabel: second.spoken, onPress, disabled: disabled || running};
  })();

  const focusNote =
    !focusPenEditId || loading
      ? null
      : changes.entries.some(
          entry => entry.change.owner?.penEditId === focusPenEditId,
        )
      ? 'Mark found: its change is open.'
      : changes.toDecide.some(item => item.item.penEditId === focusPenEditId)
      ? 'Mark selected, but its place is still open: see To decide.'
      : null;
  /** Something that holds, unless it was put away before. */
  const holds = (text: string | null | undefined, more: Partial<CardMessage> = {}): CardMessage | null =>
    text && !told.has(text) ? {status: {kind: 'notice', text}, forget: () => setTold(current => new Set([...current, text])), ...more} : null;
  const said = messageOf(review);
  const saidPage = said?.status.page;
  const inReview: CardMessage | null =
    said && saidPage !== undefined
      ? {...said, status: {...said.status, action: {label: `Show page ${saidPage + 1}`, onPress: () => reviewPage(saidPage)}}}
      : said;
  const message: CardMessage | null =
    messageOf({status: closing.status, clearStatus: closing.status?.onDismiss ?? (() => undefined)}) ??
    messageOf({status: cheatSheet.status, clearStatus: () => setCheatSheetStatus(null)}) ??
    (jumpError ? {status: {kind: 'error', text: jumpError}, forget: () => setJumpError(null)} : null) ??
    (tab === 'files'
      ? messageOf(source) ?? (notice ? {status: {kind: 'result', text: notice}, forget: onNoticeGone} : null)
      : tab === 'settings'
      ? messageOf(outline) ??
        joined(inReview, messageOf(source)) ??
        // A clean up's own section says what is in its way.
        (editsOn && !outline.planned?.cleanup ? holds(`Page ${editsOn.page + 1} ${editsOn.reason}.`) : null)
      : tab === 'thinking'
      ? (outline.status?.kind === 'error' ? messageOf(outline) : null) ?? inReview
      : joined(inReview, messageOf(source)) ??
        holds(focusNote, {staysOnTurn: true}) ??
        (loading ? null : fileNotices(source, changes.readyCount).map(text => holds(text)).find(Boolean) ?? null)) ??
    (tab === 'files' ? null : holds(changes.fontWarning));
  messageNow.current = message;
  const progress = closing.progress ?? cheatSheet.progress ?? (tab === 'settings' ? outline.progress : null) ?? review.progress ?? source.progress;

  return (
    <ScreenFrame
      title="Manuscript"
      context={[reviewContext(review), files].filter(Boolean).join(' · ')}
      help={{
        title: 'Help',
        marks: true,
        // Getting started opens once, on the first start (technical-design-release-readiness.md §5.2).
        firstStart: firstStart.current,
        onFirstStartDone: markOnboardingSeen,
        onCheatSheet: putCheatSheet,
      }}
      onClose={close}
      // While a text is corrected, Adjust… is open or Drop asks, Close waits like the tabs.
      closeDisabled={tab === 'review' && reviewBlocked}
      status={message ? {...message.status, onDismiss: message.forget} : null}
      statusInset={tab === 'review' ? panelWidth : 0}
      progress={progress}
      primary={primary}
      secondary={secondary}
      footerStart={tab === 'review' ? <ReviewNavBar nav={nav} disabled={loading || busy || reviewBlocked} /> : undefined}
      screenKey={`manuscript-${tab}`}>
      <WriteQuestion source={source} />
      <View style={styles.tabs}>
        <CountTabs<Tab>
          tabs={[
            {key: 'review', label: 'Review'},
            {key: 'thinking', label: 'Thinking', count: thinking.open.length || undefined},
            {key: 'files', label: 'Files', count: source.note?.files.length || undefined},
            {key: 'settings', label: 'Settings'},
          ]}
          activeKey={tab}
          // While a text is corrected, Adjust… is open or Drop asks, the tabs wait: leaving would
          // unmount the panel that can still cancel or finish it.
          onChange={next => {
            if (!reviewBlocked) {
              setTab(next);
            }
          }}
        />
      </View>
      {tab === 'files' ? (
        <FilesTab
          source={source}
          disabled={busy || source.busy}
          onImport={folder => {
            setImportFolder(folder);
            setView('import');
          }}
          onImportUrl={() => setView('url')}
          onExport={() => setView('export')}
        />
      ) : tab === 'review' ? (
        <ReviewTab
          review={review}
          onClose={close}
          focusPenEditId={focusPenEditId}
          onBlockedChange={onBlockedChange}
          onPanelWidth={setPanelWidth}
          nav={nav}
          onGoToPage={goToPage}
          outline={outline}
          thinking={thinking}
          typing={typing}
        />
      ) : tab === 'thinking' ? (
        <ThinkingTab thinking={thinking} outline={outline} openedOn={review.note?.currentPage ?? null} onReviewPage={reviewPage} />
      ) : (
        <SettingsScreen review={review} source={source} outline={outline} tab={settingsTab} onTab={setSettingsTab} />
      )}
    </ScreenFrame>
  );
}

/** The header's name for the linked files: the file's name, or how many there are. */
function filesLabel(source: LinkedFiles): string | null {
  const files = source.note?.files ?? [];
  const folder = source.note?.folder;
  if (folder) {
    return `${folder.name} · ${plural(files.length, 'file')}`;
  }
  if (files.length === 0) {
    return null;
  }
  return files.length === 1 ? sourceFileName(files[0].record) : plural(files.length, 'file');
}

/**
 * The write's question above the tabs: textboxes moved under another file's title (Move them /
 * Keep apart), or protected blocks deleted on the page (Remove / Keep).
 */
function WriteQuestion({source}: {source: LinkedFiles}): React.JSX.Element | null {
  const question = source.confirm;
  if (!question) {
    return null;
  }
  let text: string;
  let yes: string;
  let no: string;
  if (question.kind === 'moves') {
    const count = question.moves.reduce((sum, move) => sum + move.count, 0);
    const move = question.moves[0];
    const gone = question.moves.find(item => item.titleGone);
    text = gone
      ? `The title of ${gone.from} was deleted, so its text now belongs to ${gone.to}. Move it into ${gone.to}? (${gone.from} stays as it is.)`
      : question.moves.length === 1
      ? `${move.count === 1 ? `"${move.names[0]}"` : plural(move.count, 'block')} of ${move.from} is now under ${move.to}. Move it to ${move.to} in the files too?`
      : `${plural(count, 'block')} are now under another file's title (${question.moves
          .map(item => `${item.from} → ${item.to}`)
          .join(', ')}). Move them in the files too?`;
    yes = count > 1 ? 'Move them' : 'Move it';
    no = 'Keep apart';
  } else {
    const pending = question.pending;
    const count = pending.reduce((sum, file) => sum + file.blocks.length, 0);
    const names = pending.flatMap(file => file.blocks.map(block => blockName(block))).join(', ');
    const files = pending.map(file => file.fileName).join(', ');
    text =
      count > 1
        ? `${count} protected blocks were deleted on the page: ${names}. Remove them from ${files} too?`
        : `${names} was deleted on the page. Remove it from ${files} too?`;
    yes = count > 1 ? 'Remove all' : 'Remove';
    no = count > 1 ? 'Keep all' : 'Keep it';
  }
  return (
    <View style={styles.question}>
      <Text style={styles.questionText}>{text}</Text>
      <PillButton size="small" label={yes} disabled={source.busy} onPress={() => source.answer(true)} />
      <PillButton size="small" label={no} disabled={source.busy} onPress={() => source.answer(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  question: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    marginHorizontal: SPACING.xl,
    marginTop: SPACING.sm,
    padding: SPACING.md,
    borderWidth: 2,
    borderColor: COLORS.accent,
  },
  questionText: {
    flex: 1,
    fontSize: FONT.medium,
    color: COLORS.text,
  },
  tabs: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.sm,
  },
});
