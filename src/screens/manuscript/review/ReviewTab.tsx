/**
 * The Manuscript card's Review (technical-design-page-workspace.md §1, §4): the page as it will
 * read after Apply (`PageBody`), and a panel over the sign column for what was tapped - a change
 * (`panel/ChangePanel`), a To decide item (`panel/DecidePanel`), a comment or image (`NoteSide`), a
 * paragraph tapped in the left margin (`panel/ParagraphPanel`) or the contents
 * (`panel/ContentsPanel`). The panel's ‹ › step through the page's items; × closes it. Above the
 * page one quiet line: "Reading page n…" while ‹ Edits › waits, and the links "Read n more pages ›" and
 * "Note ›". While a text
 * is being corrected, Adjust… is open or Drop asks, Apply, the page turns, Close and "Note ›" wait
 * (`onBlockedChange`). Pick a mark (technical-design-pick-mark-in-review.md §3): the "?" panel's
 * Pick a mark closes the panel; the line above the page asks to tap the mark, the page frames the
 * candidates, and a tap opens the preview (`panel/PickPanel`) with Link.
 */
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {dropItemOfChange, dropItemOfToDecide, type DropItem} from '../../../actions/editMarkerDrop';
import {unreadPages} from '../../../domain/manuscriptPages';
import type {PenTextState} from '../../../domain/markerTypes';
import type {PageFrame} from '../../../domain/pageView/pageFrame';
import {marginSignOf} from '../../../domain/pageView/marginSigns';
import {changeLabel} from '../../../domain/marks/kinds';
import {penTextOf} from '../../../domain/marks/kinds/common';
import {pickCandidates, pickKey, type PickCandidate} from '../../../domain/marks/pickCandidates';
import type {Hit} from '../../../domain/pageView/pageViewHits';
import type {NoteRow} from '../../../domain/notes/noteRows';
import {plural} from '../../../domain/plural';
import {startAt, startAtEnd} from '../../../domain/typingStart';
import EmptyState from '../../../ui/EmptyState';
import {HandwritingZoomArea} from '../../../ui/HandwritingZoom';
import TextLink from '../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../ui/theme';
import NoteSide, {NoteDropConfirm} from '../NoteSide';
import DecidePanel, {penOf} from './panel/DecidePanel';
import type {ManuscriptReview} from '../useManuscriptReview';
import {useNotes} from '../useNotes';
import PageBody from './PageBody';
import ChangePanel from './panel/ChangePanel';
import {DropConfirm, type PenDetail} from './panel/changeParts';
import ContentsPanel from './panel/ContentsPanel';
import ParagraphPanel from './panel/ParagraphPanel';
import PickPanel from './panel/PickPanel';
import TypingLink from './panel/TypingLink';
import {subjectKey, type ReviewNav} from './useReviewNav';
import type {Outline} from '../outline/useOutline';
import type {Thinking} from '../thinking/useThinking';
import type {Typing} from '../typing/useTyping';
import MoveToThinkingPage from './panel/MoveToThinkingPage';

/**
 * Drop's question: it stays until answered or its item goes (the subject closes). What is dropped
 * is taken from the item as it is when Drop is confirmed, so a page read again meanwhile can't
 * drop old numbers.
 */
type PendingDrop = {title: string; page: number; withHandwriting: boolean; forAttention: boolean};

/** Pick a mark: the text that picks (its To decide row, to go back to) and the mark tapped. */
type Picking = {page: number; penEditId: string; name: string; decideKey: string; picked: PickCandidate | null};

interface Props {
  review: ManuscriptReview;
  /** The page and the panel's subject, shared with the footer's ‹ Page › ‹ Edits ›. */
  nav: ReviewNav;
  onClose: () => void;
  /** The pen edit whose mark was just selected (Select mark): opened first. */
  focusPenEditId: string | null;
  /** True while a text is being corrected or Drop asks: Apply waits. */
  onBlockedChange: (blocked: boolean) => void;
  /** The open panel's width, 0 without one: the status line leaves it free. */
  onPanelWidth: (width: number) => void;
  /** Close the card and show a page of the note in NOTE. */
  onGoToPage: (page: number) => void;
  /** The note's outline: a paragraph's status and level, the contents. */
  outline: Outline;
  /** The note's thinking pages: their signs, and what the panels offer. */
  thinking: Thinking;
  /** Typing into the note: where it can start. */
  typing: Typing;
}

export default function ReviewTab({
  review,
  nav,
  onClose,
  focusPenEditId,
  onBlockedChange,
  onPanelWidth,
  onGoToPage,
  outline,
  thinking,
  typing,
}: Props): React.JSX.Element {
  const {note, pages, view, loading} = review;
  const [editing, setEditing] = useState(false);
  const [pendingDrop, setPendingDrop] = useState<PendingDrop | null>(null);
  const [droppingNote, setDroppingNote] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [lines, setLines] = useState<string[][]>([]);
  const [picking, setPicking] = useState<Picking | null>(null);
  const notes = useNotes(review);
  const {page, subject, open, showPage} = nav;
  // While a change of this page is written its marks wait; its paragraphs don't.
  const saving = review.saving.has(page);
  const busy = review.busy || saving;

  useEffect(
    () => onBlockedChange(editing || adjusting || !!pendingDrop || droppingNote || !!picking),
    [adjusting, droppingNote, editing, onBlockedChange, pendingDrop, picking],
  );
  // Adjust… ended (Apply or Cancel): its nudges are stored now, not after a pause.
  const {flushEdges} = review;
  useEffect(() => {
    if (!adjusting) {
      flushEdges();
    }
  }, [adjusting, flushEdges]);
  // A new subject or a new reading ends a question or a correction.
  const leave = () => {
    setEditing(false);
    setPendingDrop(null);
    setDroppingNote(false);
  };
  const openKey = subjectKey(subject);
  useEffect(() => {
    setEditing(false);
    setPendingDrop(null);
    setDroppingNote(false);
  }, [openKey]);

  const selected = subject?.kind === 'change' ? view.entries.find(entry => entry.key === subject.key) ?? null : null;
  const decided = subject?.kind === 'decide' ? view.toDecide.find(entry => entry.key === subject.key) ?? null : null;
  const noted = subject?.kind === 'note' ? view.notes.find(entry => entry.key === subject.key) ?? null : null;

  // After Select mark: the text whose mark was selected opens, as a change or as To decide.
  const focused = useMemo(() => {
    if (!focusPenEditId) {
      return null;
    }
    const entry = view.entries.find(item => item.change.owner?.penEditId === focusPenEditId);
    if (entry) {
      return {page: entry.page, subject: {kind: 'change' as const, key: entry.key}};
    }
    const decide = view.toDecide.find(item => item.item.penEditId === focusPenEditId);
    return decide ? {page: decide.page, subject: {kind: 'decide' as const, key: decide.key}} : null;
  }, [focusPenEditId, view.entries, view.toDecide]);
  const focusedKey = focused?.subject.key ?? null;
  useEffect(() => {
    if (focused) {
      showPage(focused.page);
      open(focused.subject);
    }
    // Once per text found.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedKey]);

  const selectedPreview = selected ? pages[selected.page] : undefined;
  const selectedPen =
    selected?.change.owner?.penEditId && selectedPreview?.state === 'read'
      ? selectedPreview.preview.penEdits.find(penEdit => penEdit.id === selected.change.owner?.penEditId) ?? null
      : null;
  const decidedReview = decided ? pages[decided.page] : undefined;
  const decidedPen =
    decided && decidedReview?.state === 'read' ? penOf(decidedReview.preview.penEdits, decided.item.penEditId) : null;
  const {setSelectedPenEdit} = review;
  // The open pen edit is recognized first.
  useEffect(() => {
    setSelectedPenEdit(selected?.change.owner?.penEditId ?? decidedPen?.id ?? null);
  }, [decidedPen?.id, selected?.change.owner?.penEditId, setSelectedPenEdit]);

  const askDrop = (title: string, at: number, items: DropItem[], forAttention: boolean) => {
    setEditing(false);
    setPendingDrop({title, page: at, withHandwriting: items.some(item => !!item.penEditId), forAttention});
  };
  // The open item's drop as it is now.
  const dropNow: DropItem | null = selected
    ? dropItemOfChange(selected.change)
    : decided && decided.item.kind !== 'noParagraph'
    ? dropItemOfToDecide(decided.item)
    : null;
  const dropConfirm = pendingDrop ? (
    <DropConfirm
      title={pendingDrop.title}
      withHandwriting={pendingDrop.withHandwriting}
      busy={busy}
      onDrop={erase => {
        const at = pendingDrop.page;
        setPendingDrop(null);
        if (dropNow) {
          review.drop(at, [dropNow], erase);
        }
      }}
      onCancel={() => setPendingDrop(null)}
    />
  ) : null;

  const pageCount = note?.pageCount ?? 0;
  const unread = unreadPages(pageCount, pages);
  // A page read before is checked again in the background when it is shown.
  const {recheckPage, readPages} = review;
  useEffect(() => {
    if (pages[page]?.state === 'read') {
      recheckPage(page);
    }
    // Only when the page shown changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const viewReview = pages[page];
  // A page not read, or read without its text (a page the plugin wrote): read once for the view.
  const askedText = useRef(new Set<number>());
  useEffect(() => {
    if (page >= pageCount || loading || busy) {
      return;
    }
    if (!viewReview || viewReview.state === 'unread') {
      readPages([page]);
    } else if (viewReview.state === 'read' && !viewReview.preview.pageText && !askedText.current.has(page)) {
      askedText.current.add(page);
      readPages([page]);
    }
  }, [busy, loading, page, pageCount, readPages, viewReview]);

  // Pick a mark: the page's candidates, and the end of picking when the page turns.
  const candidates = useMemo(() => (viewReview?.state === 'read' ? pickCandidates(viewReview.preview) : []), [viewReview]);
  useEffect(() => {
    if (picking && picking.page !== page) {
      setPicking(null);
    }
  }, [page, picking]);
  const pickSet = useMemo(
    () => (picking && !picking.picked ? new Set(candidates.map(candidate => pickKey(candidate.target))) : null),
    [candidates, picking],
  );
  const endPicking = (back: boolean) => {
    const was = picking;
    setPicking(null);
    if (back && was) {
      nav.open({kind: 'decide', key: was.decideKey});
    }
  };
  const pickHit = (hit: Hit) => {
    const key = hit.kind === 'change' ? hit.opId : hit.key;
    const candidate = candidates.find(item => pickKey(item.target) === key);
    if (picking && candidate) {
      setPicking({...picking, picked: candidate});
    }
  };

  // The open item's sign is filled on the page.
  const current: {kind: Hit['kind']; id: string} | null = selected
    ? {kind: 'change', id: selected.change.id}
    : decided
    ? {kind: 'decide', id: decided.item.key}
    : noted
    ? {kind: 'note', id: noted.row.id}
    : null;
  // A paragraph tapped in the left margin: by its place on the page.
  // The page's changes whose place is unsure and not yet said to look right.
  const unsure = useMemo(
    () =>
      new Set(
        viewReview?.state === 'read'
          ? viewReview.preview.changes.filter(change => change.uncertain && !review.placeConfirmed(page, change)).map(change => change.id)
          : [],
      ),
    [page, review, viewReview],
  );
  const textboxes = useMemo(() => (viewReview?.state === 'read' ? viewReview.preview.pageText?.textboxes ?? [] : []), [viewReview]);
  const openParagraph = (uuid: string) => {
    const textbox = textboxes.find(item => item.uuid === uuid);
    if (textbox) {
      nav.open({kind: 'paragraph', page, numInPage: textbox.numInPage});
    }
  };
  const paragraphUuid =
    subject?.kind === 'paragraph' && subject.page === page
      ? textboxes.find(item => item.numInPage === subject.numInPage)?.uuid ?? null
      : null;
  const disabled = review.busy || loading;
  const {signs} = thinking;
  const thinkingSigns = useMemo(() => {
    const byNum = signs(page);
    return new Map(textboxes.flatMap(item => (byNum.has(item.numInPage) ? [[item.uuid, byNum.get(item.numInPage) as string[]] as const] : [])));
  }, [page, signs, textboxes]);
  // The outline is needed to say which section a comment belongs to.
  const {blocks, load: loadOutline} = outline;
  const wantsOutline = !!noted && !blocks;
  useEffect(() => {
    if (wantsOutline) {
      loadOutline();
    }
  }, [loadOutline, wantsOutline]);
  /** The outline's block of the paragraph a comment belongs to. */
  const blockOfNote = ({at}: NoteRow) => {
    const paragraph = at ? notes.paragraphs(at.page).find(item => item.uuid === at.uuid) : undefined;
    return blocks?.find(block => block.page === paragraph?.page && block.numInPage === paragraph?.numInPage) ?? null;
  };

  const siblings = selected
    ? (lines.find(line => line.includes(selected.change.id)) ?? [selected.change.id]).flatMap(opId => {
        const entry = view.entries.find(item => item.page === selected.page && item.change.id === opId);
        return entry ? [{opId, sign: marginSignOf(entry.change)}] : [];
      })
    : [];
  const side = picking?.picked ? (
    <PickPanel
      name={picking.name}
      candidate={picking.picked}
      insert={penTextOf(review.penStates[picking.penEditId])}
      busy={busy || loading}
      onLink={() => {
        const {page: at, penEditId, picked} = picking;
        setPicking(null);
        if (picked) {
          review.linkMark(at, penEditId, picked.strokeNums);
        }
      }}
      onPickAnother={() => setPicking({...picking, picked: null})}
      onCancel={() => endPicking(true)}
    />
  ) : selected ? (
    <ChangePanel
      change={selected.change}
      siblings={siblings}
      onSwitch={opId => nav.openHit({kind: 'change', opId})}
      pen={
        selectedPen
          ? {view: selectedPen, status: selected.change.penStatus ?? 'recognizing', text: penTextOf(review.penStates[selectedPen.id])}
          : null
      }
      editing={editing && !!selectedPen}
      onEditing={setEditing}
      onAdjusting={setAdjusting}
      busy={busy}
      onSaveText={text => selectedPen && review.correct(selectedPen.id, text)}
      onRecognizeAgain={() => selectedPen && review.recognizeAgain(selectedPen.id)}
      onNudge={(edge, delta) => review.nudge(selected.change, edge, delta)}
      onFixCase={fixCase => review.setFixCase(selected.change.id, fixCase)}
      onLooksRight={
        selected.change.uncertain && !review.placeConfirmed(selected.page, selected.change)
          ? () => review.confirmPlace(selected.page, selected.change)
          : null
      }
      onRemovePunct={removePunct => review.setRemovePunct(selected.change.id, removePunct)}
      onPunctChar={char => review.setPunctChar(selected.change.id, char)}
      onDrop={
        dropItemOfChange(selected.change)
          ? () =>
              askDrop(`Drop ${changeLabel(selected.change).toLowerCase()}?`, selected.page, [dropItemOfChange(selected.change) as DropItem], false)
          : null
      }
      dropConfirm={dropConfirm}
    />
  ) : decided ? (
    <DecidePanel
      entry={decided}
      pen={
        decidedPen
          ? {view: decidedPen, status: penStatusOf(review.penStates[decidedPen.id]), text: penTextOf(review.penStates[decidedPen.id])}
          : null
      }
      insert={decidedPen ? penTextOf(review.penStates[decidedPen.id]) : ''}
      busy={busy || loading}
      editing={editing && !!decidedPen}
      onEditing={setEditing}
      onSaveText={text => decidedPen && review.correct(decidedPen.id, text)}
      onRecognizeAgain={() => decidedPen && review.recognizeAgain(decidedPen.id)}
      onHere={(edges, option) => review.here(decided.page, decided.item, edges, option)}
      onSelectMark={() => decided.item.penEditId && review.selectMark(decided.item.penEditId, onClose)}
      onPickMark={
        decided.item.kind === 'noMark' && decided.item.penEditId && decided.page === page && candidates.length > 0
          ? () => {
              const id = decided.item.penEditId as string;
              leave();
              setPicking({page, penEditId: id, name: decided.item.summary, decideKey: decided.key, picked: null});
              nav.close();
            }
          : null
      }
      onPlaceHere={() => decided.item.penEditId && review.placeHere(decided.page, decided.item.penEditId)}
      onKeepAs={kind => decided.item.penEditId && review.convert(decided.page, decided.item.penEditId, kind)}
      onStepParagraph={direction => decided.item.penEditId && notes.step({id: decided.item.penEditId, page: decided.page, at: null}, direction)}
      onIgnore={() => review.ignore(decided.page, decided.item)}
      onDrop={
        decided.item.kind === 'noParagraph'
          ? () => setDroppingNote(true)
          : dropItemOfToDecide(decided.item)
          ? () =>
              askDrop(
                decided.item.kind === 'unclear' ? 'Remove these strokes from the page?' : `Drop ${decided.item.summary.toLowerCase()}?`,
                decided.page,
                [dropItemOfToDecide(decided.item) as DropItem],
                true,
              )
          : null
      }
      dropConfirm={
        decided.item.kind === 'noParagraph' && droppingNote ? (
          <NoteDropConfirm
            kind={decided.item.summary === 'Image' ? 'image' : 'comment'}
            busy={busy}
            onDrop={() => {
              setDroppingNote(false);
              if (decided.item.penEditId) {
                notes.drop({id: decided.item.penEditId, page: decided.page, at: null});
              }
            }}
            onCancel={() => setDroppingNote(false)}
          />
        ) : pendingDrop?.forAttention ? (
          dropConfirm
        ) : null
      }
    />
  ) : noted ? (
    <NoteSide
      entry={noted}
      pageRects={notes.paragraphs(noted.page).map(item => item.rect)}
      penState={review.penStates[noted.row.id] ?? null}
      busy={busy || loading}
      editing={editing}
      onEditing={setEditing}
      onRead={() => review.readNote(noted.row.id, noted.page)}
      onSaveText={text => review.correct(noted.row.id, text)}
      onStep={direction => notes.step(noted.row, direction)}
      onDone={done => notes.setDone(noted.row, done)}
      onPlace={place => notes.setPlace(noted.row, place)}
      onUseAsText={() => notes.useAsText(noted.row)}
      onUpdateImage={() => notes.updateImage(noted.row)}
      onDrop={() => notes.drop(noted.row)}
      renderMove={(text, onCancel) => (
        <MoveToThinkingPage
          thinking={thinking}
          source={{kind: 'comment', id: noted.row.id, text}}
          place={blockOfNote(noted.row)}
          from={noted.page}
          onMoved={nav.close}
          onCancel={onCancel}
        />
      )}
    />
  ) : subject?.kind === 'paragraph' ? (
    <ParagraphPanel
      key={openKey}
      outline={outline}
      thinking={thinking}
      page={subject.page}
      numInPage={subject.numInPage}
      disabled={review.busy || loading}
      editing={editing}
      onEditing={setEditing}
      onReviewPage={showPage}
      onMoved={nav.close}
      renderTyping={block => {
        const start = startAt(block);
        return (
          start && (
            <TypingLink label={start.kind === 'in' ? 'Type from here ›' : 'Type below ›'} offer={typing.offer(start)} disabled={disabled} onOpen={nav.openHit} />
          )
        );
      }}
    />
  ) : subject?.kind === 'contents' ? (
    <ContentsPanel
      outline={outline}
      page={page}
      disabled={review.busy || loading}
      onPage={at => {
        showPage(at);
        open({kind: 'contents'});
      }}
    />
  ) : null;

  // Under the page's last text, or on an empty page. What typing waits for is said in the paragraph's panel.
  const end = blocks && !picking && viewReview?.state === 'read' ? startAtEnd(blocks, page) : null;
  const endOffer = end && typing.offer(end);
  const foot =
    !end || !endOffer ? null : end.kind === 'page' ? (
      <TypingLink label="Type here ›" offer={endOffer} disabled={disabled} onOpen={nav.openHit} />
    ) : (
      <TextLink
        label="Type here ›"
        accessibilityLabel="Type under the last paragraph"
        onPress={() => {
          const explain = () => nav.open({kind: 'paragraph', page, numInPage: end.block.numInPage});
          if (endOffer.wait) {
            explain();
          } else {
            endOffer.begin().then(opened => opened || explain());
          }
        }}
        disabled={disabled || endOffer.disabled || !!side}
      />
    );

  const locked = editing || adjusting || !!pendingDrop || droppingNote || !!picking;
  const renderPanel = (frame: PageFrame) =>
    side ? (
      <HandwritingZoomArea panelX={frame.panelX} panelWidth={frame.panelWidth}>
        <PanelRoom width={frame.panelWidth} onWidth={onPanelWidth} />
        <View style={[styles.panel, {left: frame.panelX, width: frame.panelWidth}]}>
          <View style={styles.panelBody}>{side}</View>
          <View style={styles.panelFoot}>
            <StepButton label="‹" accessibilityLabel="Previous on this page" onPress={() => nav.stepItem(-1)} disabled={disabled || locked || !nav.canStepItem(-1)} />
            <View style={styles.spacer} />
            <StepButton
              label="×"
              accessibilityLabel="Close"
              onPress={() => (picking ? endPicking(true) : nav.close())}
              disabled={locked && !picking}
            />
            <View style={styles.spacer} />
            <StepButton label="›" accessibilityLabel="Next" onPress={() => nav.stepItem(1)} disabled={disabled || locked || !nav.canStepItem(1)} />
          </View>
        </View>
      </HandwritingZoomArea>
    ) : null;

  return (
    <View style={styles.tab}>
      {picking ? (
        <View style={[styles.links, styles.strip]}>
          <Text style={styles.stripText} numberOfLines={2}>
            {pickPrompt(picking, penTextOf(review.penStates[picking.penEditId]))}
          </Text>
          <TextLink label="Cancel" accessibilityLabel="Stop picking a mark" onPress={() => endPicking(true)} disabled={busy} />
        </View>
      ) : (
        <View style={styles.links}>
          {nav.readingFor !== null ? <Text style={styles.linkText}>{`Reading page ${nav.readingFor + 1}…`}</Text> : null}
          <View style={styles.spacer} />
          {unread.length > 0 ? <TextLink label={`Read ${plural(unread.length, 'more page')} ›`} accessibilityLabel={`Read ${plural(unread.length, 'more page')}`} onPress={() => readPages(unread)} disabled={disabled} /> : null}
          {pageCount > 0 ? <TextLink label="Note ›" accessibilityLabel="Open this page in the note" onPress={() => onGoToPage(page)} disabled={disabled || locked} /> : null}
        </View>
      )}
      <View style={styles.page}>
        {viewReview?.state === 'failed' ? (
          <EmptyState title={`Page ${page + 1} could not be read`} text={viewReview.message} />
        ) : (
          <PageBody
            page={page}
            preview={viewReview?.state === 'read' ? viewReview.preview : null}
            current={current}
            onOpen={hit => {
              if (picking) {
                pickHit(hit);
              } else if (!locked) {
                leave();
                nav.openHit(hit);
              }
            }}
            renderPanel={renderPanel}
            onLines={setLines}
            onParagraph={uuid => {
              if (!locked) {
                leave();
                openParagraph(uuid);
              }
            }}
            paragraphUuid={paragraphUuid}
            thinkingSigns={thinkingSigns}
            holdSize={locked}
            unsure={unsure}
            pick={pickSet}
            foot={foot}
          />
        )}
      </View>
    </View>
  );
}

function StepButton({
  label,
  accessibilityLabel,
  onPress,
  disabled,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  disabled: boolean;
}): React.JSX.Element {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} disabled={disabled} style={styles.step}>
      <Text style={[styles.stepText, disabled ? styles.off : null]}>{label}</Text>
    </Pressable>
  );
}

/** The title line's rough overview of the note: pages, edits, and what is still to decide. */
export function reviewContext(review: ManuscriptReview): string {
  const {note, view, loading} = review;
  return [
    note && note.pageCount > 1 ? plural(note.pageCount, 'page') : note ? `Page ${note.currentPage + 1}` : null,
    loading && view.entries.length === 0 ? null : plural(view.entries.length, 'edit'),
    view.toDecide.length > 0 ? `${view.toDecide.length} to decide` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The line above the page while picking: which text, and what to do. */
function pickPrompt(picking: Picking, text: string): string {
  if (picking.picked) {
    return `${picking.name}: check the preview, then Link`;
  }
  const words = text.trim();
  const shown = words.length > 28 ? `${words.slice(0, 27)}…` : words;
  return `${picking.name}${shown ? ` "${shown}"` : ''}: tap the mark it belongs to`;
}

/** A To decide text's state for its pen text: being recognized until its text is known. */
function penStatusOf(state: PenTextState | undefined): PenDetail['status'] {
  if (!state || state.status === 'recognizing' || state.status === 'waiting') {
    return 'recognizing';
  }
  return state.status === 'done' ? 'ready' : state.status;
}

/** Says how wide the panel is while it is open. */
function PanelRoom({width, onWidth}: {width: number; onWidth: (width: number) => void}): null {
  useEffect(() => {
    onWidth(width);
    return () => onWidth(0);
  }, [onWidth, width]);
  return null;
}

const styles = StyleSheet.create({
  tab: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  links: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    marginHorizontal: SPACING.xl,
    minHeight: 40,
  },
  linkText: {
    fontSize: FONT.small,
    color: COLORS.text,
  },
  spacer: {
    flex: 1,
  },
  strip: {
    borderBottomWidth: 2,
    borderBottomColor: COLORS.text,
  },
  stripText: {
    flex: 1,
    fontSize: FONT.small,
    fontWeight: '600',
    color: COLORS.text,
  },
  page: {
    flex: 1,
  },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: COLORS.background,
    borderLeftWidth: 1,
    borderLeftColor: COLORS.text,
    paddingLeft: SPACING.base,
    paddingRight: SPACING.sm,
  },
  panelBody: {
    flex: 1,
    paddingTop: SPACING.sm,
  },
  panelFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  step: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: {
    fontSize: FONT.large,
    color: COLORS.text,
  },
  off: {
    color: COLORS.muted,
  },
});
