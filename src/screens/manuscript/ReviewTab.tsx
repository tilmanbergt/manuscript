/**
 * The Manuscript card's Review tab (technical-design-manuscript.md §4, §6; canvas row
 * "Manuscript").
 *
 * The page strip: every page of the note with its count of changes and items to decide (✓ none,
 * ? not read yet); tapping a page shows only its own (and reads it first), "Read n pages" reads
 * the rest. Four tabs, New text n · Marks m · To decide k · Notes j (technical-design-mark-dialogue.md
 * §5.3, §13.5; technical-design-comments-images.md §5.2). New text: the changes with tagged text, by their number on the page, which is
 * circled as on the page; Marks: the other changes in reading order, each with its kind's symbol.
 * Left, the changes, each with its changed text in full and a few words of context, and Drop; right, the side bar for the selected change, with its text to correct, its
 * edges and its actions. To decide: left, what the review can't make a change of on its own;
 * right, its side (`ToDecideSide`). Notes: the comments and images, which are no changes, and
 * their side (`NoteSide`). Drop asks in the side bar, so rows never change height.
 *
 * Two modes, switched by List · Page in the header line and remembered: the List above, and the
 * page view (`review/PageBody`, technical-design-page-review.md), the page as it will read after
 * Apply. A tap on a change there opens the List on that page with it selected; "‹ Page" goes back.
 */
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View, type LayoutChangeEvent} from 'react-native';
import {dropItemOfToDecide, dropItemOfOperation, type DropItem} from '../../actions/editMarkerDrop';
import {unreadPages, type ManuscriptEntry} from '../../domain/manuscriptPages';
import {firstWords, lastWords} from '../../domain/markerHunks';
import type {ChangeHunk, PenTextState} from '../../domain/markerTypes';
import {plural} from '../../domain/plural';
import {estimateLines, segmentsText} from '../../domain/textPages';
import {NO_MARKS} from '../../domain/helpTexts';
import type {Hit} from '../../domain/pageView/pageViewHits';
import {notesList, rowMarker, splitReviewLists} from '../../domain/reviewLists';
import CountTabs from '../../ui/CountTabs';
import EmptyState from '../../ui/EmptyState';
import PagedSection from '../../ui/PagedSection';
import PillButton from '../../ui/PillButton';
import {renderSegments} from '../../ui/Segments';
import {COLORS, FONT, LINE_HEIGHT, RADII, SPACING} from '../../ui/theme';
import ChangeSide, {DropConfirm, type PenDetail} from './ChangeSide';
import ToDecideList from './ToDecideList';
import ToDecideSide, {penOf} from './ToDecideSide';
import NotesList from './NotesList';
import NoteSide, {NoteDropConfirm} from './NoteSide';
import type {ManuscriptReview} from './useManuscriptReview';
import {useNotes} from './useNotes';
import PageBody from './review/PageBody';
import ReviewModeBar from './review/ReviewModeBar';
import type {ReviewList, ReviewNav} from './review/useReviewNav';

/** Words of context a list row shows on each side of a change. */
const ROW_CONTEXT_WORDS = 6;
/** The row's border width (the selected row's frame), top and bottom. */
const ROW_BORDER = 2;
/** Room a row needs besides its text: border, padding, the label line, the meta line, a spare. */
const ROW_CHROME = 2 * ROW_BORDER + 2 * SPACING.sm + 2 * LINE_HEIGHT.small + SPACING.sm;
/** Width taken from a row's text: the number (32), the Drop button (generous), the gaps, padding and border. */
const ROW_SIDES = 32 + 96 + 2 * SPACING.md + 2 * (SPACING.sm + ROW_BORDER);
/** Average character width of the row text as a share of its size; generous, as changes are bold. */
const ROW_CHAR_WIDTH_SHARE = 0.6;
/** The longest heading name the top line's link into the Outline shows. */
const OUTLINE_NAME_MAX = 24;

type PendingDrop = {title: string; page: number; items: DropItem[]; withHandwriting: boolean; forAttention: boolean};

interface Props {
  review: ManuscriptReview;
  /** The page, mode and current items, shared with the footer's ‹ Page › ‹ Change ›. */
  nav: ReviewNav;
  onClose: () => void;
  /** The pen edit whose mark was just selected (Select mark): shown first. */
  focusPenEditId: string | null;
  /** True while a text is being corrected or Drop asks: Apply waits. */
  onBlockedChange: (blocked: boolean) => void;
  /** Close the card and show a page of the note in NOTE. */
  onGoToPage: (page: number) => void;
  /** The Outline with this paragraph in its panel. */
  onShowInOutline: (page: number, numInPage: number) => void;
  /** The heading a paragraph belongs to, when the Outline has read the note. */
  outlineTitle: (page: number, numInPage: number) => string | null;
}

export default function ReviewTab({
  review,
  nav,
  onClose,
  focusPenEditId,
  onBlockedChange,
  onGoToPage,
  onShowInOutline,
  outlineTitle,
}: Props): React.JSX.Element {
  const {note, pages, view, loading, busy, applied} = review;
  const [editing, setEditing] = useState(false);
  const [pendingDrop, setPendingDrop] = useState<PendingDrop | null>(null);
  const [droppingNote, setDroppingNote] = useState(false);
  const notes = useNotes(review);
  const [listWidth, setListWidth] = useState(0);
  const page = nav.page;

  useEffect(() => onBlockedChange(editing || !!pendingDrop || droppingNote), [droppingNote, editing, onBlockedChange, pendingDrop]);

  const lists = useMemo(() => splitReviewLists(onPage(view.entries, page)), [view.entries, page]);
  // Null: New text when it has changes, else Marks (technical-design-mark-dialogue.md §13.5).
  const list: ReviewList = nav.list ?? (lists.text.length > 0 ? 'text' : 'marks');
  const entries = list === 'marks' ? lists.marks : lists.text;
  const toDecide = useMemo(() => onPage(view.toDecide, page), [view.toDecide, page]);
  const noteEntries = useMemo(() => notesList(onPage(view.notes, page)), [view.notes, page]);
  const noted = noteEntries.find(entry => entry.key === nav.noteKey) ?? noteEntries[0] ?? null;
  useEffect(() => {
    setPendingDrop(null);
    setDroppingNote(false);
  }, [view]);

  // The current change stays while it is in the list; else the one whose mark was just selected,
  // else the first. A pen edit's text arriving re-assembles the list but keeps the selection.
  const changeKey = entries.map(entry => entry.key).join('|');
  const focused = focusPenEditId
    ? view.entries.find(entry => entry.operation.penEditId === focusPenEditId) ?? null
    : null;
  const kept = nav.changeKey && entries.some(entry => entry.key === nav.changeKey) ? nav.changeKey : null;
  const firstKey = kept ?? (focused && entries.includes(focused) ? focused.key : null) ?? entries[0]?.key ?? null;
  const {select: navSelect, setList, showPage} = nav;
  useEffect(() => {
    // Only the List always has a row selected; the page view frames only what was chosen.
    if (nav.mode === 'list' && firstKey && firstKey !== nav.changeKey && (list === 'text' || list === 'marks')) {
      navSelect('text', firstKey);
    }
  }, [changeKey, firstKey, list, nav.changeKey, nav.mode, navSelect]);
  const focusedList: ReviewList | null = focused ? (focused.operation.penEditId ? 'text' : 'marks') : null;
  const focusedPage = focused?.page ?? null;
  useEffect(() => {
    if (focusedList && focusedPage !== null) {
      showPage(focusedPage);
      setList(focusedList);
    }
  }, [focusedList, focusedPage, focusPenEditId, setList, showPage]);
  // A text whose mark was selected but still can't be placed is shown in To decide.
  const focusedDecide = focusPenEditId && !focused ? view.toDecide.find(entry => entry.item.penEditId === focusPenEditId) ?? null : null;
  useEffect(() => {
    if (focusedDecide) {
      showPage(focusedDecide.page);
      setList('decide');
      navSelect('decide', focusedDecide.key);
    }
  }, [focusedDecide, navSelect, setList, showPage]);
  const decided = toDecide.find(entry => entry.key === nav.decideKey) ?? toDecide[0] ?? null;
  const decidedReview = decided ? pages[decided.page] : undefined;
  const decidedPen =
    decided && decidedReview?.state === 'read' ? penOf(decidedReview.preview.penEdits, decided.item.penEditId) : null;

  const selected = entries.find(entry => entry.key === nav.changeKey) ?? entries[0] ?? null;
  const selectedPreview = selected ? pages[selected.page] : undefined;
  const selectedPen =
    selected?.operation.penEditId && selectedPreview?.state === 'read'
      ? selectedPreview.preview.penEdits.find(penEdit => penEdit.id === selected.operation.penEditId) ?? null
      : null;
  const {setSelectedPenEdit} = review;
  // The selected pen edit is recognized first.
  useEffect(() => {
    setSelectedPenEdit(selected?.operation.penEditId ?? null);
  }, [selected?.operation.penEditId, setSelectedPenEdit]);

  const select = (key: string) => {
    setEditing(false);
    setPendingDrop(null);
    navSelect('text', key);
  };
  const askDrop = (title: string, at: number, items: DropItem[], forAttention: boolean) => {
    setEditing(false);
    setPendingDrop({title, page: at, items, withHandwriting: items.some(item => !!item.penEditId), forAttention});
  };
  const dropConfirm = pendingDrop ? (
    <DropConfirm
      title={pendingDrop.title}
      withHandwriting={pendingDrop.withHandwriting}
      busy={busy}
      onDrop={erase => {
        const {page: at, items} = pendingDrop;
        setPendingDrop(null);
        review.drop(at, items, erase);
      }}
      onCancel={() => setPendingDrop(null)}
    />
  ) : null;

  const pageCount = note?.pageCount ?? 0;
  const unread = unreadPages(pageCount, pages);
  // A page read before is checked again in the background when it is shown; its list updates if it changed.
  const {recheckPage, readPages} = review;
  useEffect(() => {
    if (pages[page]?.state === 'read') {
      recheckPage(page);
    }
    // Only when the page shown changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const textWidth = Math.max(160, listWidth - ROW_SIDES);
  const rowHeight = (entry: ManuscriptEntry) =>
    ROW_CHROME +
    estimateLines(rowText(entry.hunk), textWidth, FONT.medium, ROW_CHAR_WIDTH_SHARE) * LINE_HEIGHT.medium;

  const viewReview = pages[page];
  // A page not read, or read without its text (a page the plugin wrote): read once for the view.
  const askedText = useRef(new Set<number>());
  useEffect(() => {
    if (page >= pageCount || loading || busy) {
      return;
    }
    if (!viewReview || viewReview.state === 'unread') {
      readPages([page]);
    } else if (nav.mode === 'page' && viewReview.state === 'read' && !viewReview.preview.pageText && !askedText.current.has(page)) {
      askedText.current.add(page);
      readPages([page]);
    }
  }, [busy, loading, nav.mode, page, pageCount, readPages, viewReview]);

  const leave = () => {
    setEditing(false);
    setPendingDrop(null);
    setDroppingNote(false);
  };
  // What the page view frames: the item last chosen in the List, when it is on this page.
  const framed: {kind: Hit['kind']; id: string} | null =
    list === 'decide'
      ? decided && decided.page === page
        ? {kind: 'decide', id: decided.item.key}
        : null
      : list === 'notes'
      ? noted && noted.page === page
        ? {kind: 'note', id: noted.row.id}
        : null
      : selected && selected.page === page && selected.key === nav.changeKey
      ? {kind: 'change', id: selected.operation.id}
      : null;
  const onThisPage = <T extends {page: number}>(items: T[]) => items.filter(item => item.page === page).length;
  const pageCounts = [
    plural(onThisPage(view.entries), 'change'),
    onThisPage(view.toDecide) > 0 ? `${onThisPage(view.toDecide)} to decide` : null,
    onThisPage(view.notes) > 0 ? plural(onThisPage(view.notes), 'note') : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const headerText =
    nav.readingFor !== null
      ? `Reading page ${nav.readingFor + 1}…`
      : `Page ${page + 1} of ${Math.max(1, pageCount)}${viewReview?.state === 'read' ? ` · ${pageCounts}` : ''}`;
  // "§ <heading> ›" into the Outline: the selected change's paragraph in the List, the page's first
  // paragraph in the page view.
  const outlineAt =
    nav.mode === 'list' && selected && selected.page === page
      ? selected.operation.targetTextboxNumInPage
      : viewReview?.state === 'read'
      ? viewReview.preview.pageText?.textboxes[0]?.numInPage ?? null
      : null;
  const fullName = outlineAt !== null ? outlineTitle(page, outlineAt) : null;
  // Short enough for the top line.
  const outlineName = fullName && fullName.length > OUTLINE_NAME_MAX ? `${fullName.slice(0, OUTLINE_NAME_MAX - 1)}…` : fullName;
  const bar = (
    <ReviewModeBar
      mode={nav.mode}
      onMode={next => {
        leave();
        nav.setMode(next);
      }}
      text={headerText}
      onBackToPage={nav.mode === 'list' && nav.fromTap ? () => {
        leave();
        nav.backToPage();
      } : null}
      onReadAll={unread.length > 0 ? {label: `Read ${plural(unread.length, 'page')}`, onPress: () => readPages(unread)} : null}
      onOpenInNote={pageCount > 0 ? () => onGoToPage(page) : null}
      onOutline={
        outlineAt !== null
          ? {label: outlineName ? `§ ${outlineName} ›` : 'In the Outline ›', onPress: () => onShowInOutline(page, outlineAt)}
          : null
      }
      disabled={busy || loading}
    />
  );

  if (nav.mode === 'page') {
    return (
      <View style={styles.tab}>
        {bar}
        <View style={styles.pageBody}>
          {viewReview?.state === 'failed' ? (
            <EmptyState title={`Page ${page + 1} could not be read`} text={viewReview.message} />
          ) : (
            <PageBody
              notePath={note?.notePath ?? ''}
              page={page}
              preview={viewReview?.state === 'read' ? viewReview.preview : null}
              current={framed}
              onOpen={hit => {
                leave();
                nav.openHit(hit);
              }}
            />
          )}
        </View>
      </View>
    );
  }
  const header = applied ? 'Applied' : `Edits on page ${page + 1}`;

  return (
    <View style={styles.tab}>
      {bar}
      <View style={styles.tabs}>
        <CountTabs<ReviewList>
          tabs={[
            {key: 'text', label: 'New text', count: lists.text.length},
            {key: 'marks', label: 'Marks', count: lists.marks.length},
            {key: 'decide', label: 'To decide', count: toDecide.length},
            {key: 'notes', label: 'Notes', count: noteEntries.length},
          ]}
          activeKey={list}
          onChange={key => {
            setEditing(false);
            setPendingDrop(null);
            setDroppingNote(false);
            setList(key);
          }}
        />
      </View>
      <View style={styles.columns}>
        <View style={styles.list} onLayout={(event: LayoutChangeEvent) => setListWidth(event.nativeEvent.layout.width)}>
          {list === 'notes' ? (
            <NotesList
              entries={noteEntries}
              selectedKey={noted?.key ?? null}
              onSelect={key => {
                setEditing(false);
                navSelect('notes', key);
              }}
              penStates={review.penStates}
              severalPages={pageCount > 1}
              resetKey={`${page}|${noteEntries.map(entry => entry.key).join('|')}`}
            />
          ) : list === 'decide' ? (
            <ToDecideList
              entries={toDecide}
              selectedKey={decided?.key ?? null}
              onSelect={key => {
                setEditing(false);
                setPendingDrop(null);
                navSelect('decide', key);
              }}
              penStates={review.penStates}
              severalPages={pageCount > 1}
              resetKey={`${page}|${toDecide.map(entry => entry.key).join('|')}`}
            />
          ) : listWidth > 0 ? (
            <PagedSection
              header={header}
              rows={entries}
              rowHeight={rowHeight}
              resetKey={`${page}|${changeKey}`}
              emptyHint={loading ? 'Reading the marks…' : list === 'text' ? 'No tagged text here.' : 'No other marks here.'}
              viewportContent={!loading && view.entries.length === 0 ? <EmptyState {...NO_MARKS} /> : undefined}
              renderRow={entry => {
                const dropItem = !applied ? dropItemOfOperation(entry.operation) : null;
                return (
                  <HunkRow
                    key={entry.key}
                    hunk={entry.hunk}
                    page={pageCount > 1 ? entry.page : null}
                    marker={rowMarker(entry)}
                    height={rowHeight(entry)}
                    selected={entry.key === selected?.key}
                    onPress={() => select(entry.key)}
                    onDrop={
                      dropItem
                        ? () => {
                            select(entry.key);
                            askDrop(`Drop ${entry.hunk.label.toLowerCase()}?`, entry.page, [dropItem], false);
                          }
                        : null
                    }
                    disabled={busy || loading}
                  />
                );
              }}
            />
          ) : null}
        </View>
        <View style={styles.side}>
          {list === 'notes' ? (
            noted ? (
              <NoteSide
                entry={noted}
                pageRects={notes.paragraphs(noted.page).map(item => item.rect)}
                penState={review.penStates[noted.row.id] ?? null}
                busy={busy || loading || applied}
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
              />
            ) : null
          ) : list === 'decide' ? (
            decided ? (
              <ToDecideSide
                entry={decided}
                pageRects={decidedReview?.state === 'read' ? decidedReview.preview.base?.pageRects ?? [] : []}
                pen={
                  decidedPen
                    ? {
                        view: decidedPen,
                        status: penStatusOf(review.penStates[decidedPen.id]),
                        text: penTextNow(review.penStates[decidedPen.id]),
                      }
                    : null
                }
                insert={decidedPen ? penTextNow(review.penStates[decidedPen.id]) : ''}
                busy={busy || loading || applied}
                editing={editing && !!decidedPen}
                onEditing={setEditing}
                onSaveText={text => decidedPen && review.correct(decidedPen.id, text)}
                onHere={(edges, option) => review.here(decided.page, decided.item, edges, option)}
                onSelectMark={() => decided.item.penEditId && review.selectMark(decided.item.penEditId, onClose)}
                onPlaceHere={() => decided.item.penEditId && review.placeHere(decided.page, decided.item.penEditId)}
                onKeepAs={kind => decided.item.penEditId && review.convert(decided.page, decided.item.penEditId, kind)}
                onStepParagraph={direction =>
                  decided.item.penEditId && notes.step({id: decided.item.penEditId, page: decided.page, at: null}, direction)
                }
                onIgnore={() => review.ignore(decided.page, decided.item)}
                onDrop={
                  decided.item.kind === 'noParagraph'
                    ? () => setDroppingNote(true)
                    : !applied && dropItemOfToDecide(decided.item)
                    ? () =>
                        askDrop(
                          decided.item.kind === 'unclear'
                            ? 'Remove these strokes from the page?'
                            : `Drop ${decided.item.summary.toLowerCase()}?`,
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
            ) : null
          ) : selected ? (
            <ChangeSide
              operation={selected.operation}
              hunk={selected.hunk}
              result={
                selectedPreview?.state === 'read'
                  ? selectedPreview.preview.results[selected.operation.targetTextboxUuid] ?? null
                  : null
              }
              pen={
                selectedPen
                  ? {
                      view: selectedPen,
                      status: selected.operation.penStatus ?? 'recognizing',
                      text: penTextNow(review.penStates[selectedPen.id]),
                    }
                  : null
              }
              editing={editing && !!selectedPen}
              onEditing={setEditing}
              busy={busy || applied}
              onSaveText={text => selectedPen && review.correct(selectedPen.id, text)}
              onRecognizeAgain={() => selectedPen && review.recognizeAgain(selectedPen.id)}
              onNudge={(edge, delta) => review.nudge(selected.operation, edge, delta)}
              onFixCase={fixCase => review.setFixCase(selected.operation.id, fixCase)}
              onRemovePunct={removePunct => review.setRemovePunct(selected.operation.id, removePunct)}
              onPunctChar={char => review.setPunctChar(selected.operation.id, char)}
              onDrop={
                !applied && dropItemOfOperation(selected.operation)
                  ? () =>
                      askDrop(
                        `Drop ${selected.hunk.label.toLowerCase()}?`,
                        selected.page,
                        [dropItemOfOperation(selected.operation) as DropItem],
                        false,
                      )
                  : null
              }
              dropConfirm={dropConfirm}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** What the header says about the review: pages, edits, recognizing, to decide. */
export function reviewContext(review: ManuscriptReview): string {
  const {note, view, loading} = review;
  return [
    note && note.pageCount > 1 ? plural(note.pageCount, 'page') : note ? `Page ${note.currentPage + 1}` : null,
    loading && view.entries.length === 0 ? null : plural(view.entries.length, 'edit'),
    view.pendingCount > 0 ? `${view.pendingCount} recognizing` : null,
    view.toDecide.length > 0 ? `${view.toDecide.length} to decide` : null,
    view.notes.length > 0 ? plural(view.notes.length, 'note') : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The items on the page shown. */
function onPage<T extends {page: number}>(items: T[], page: number): T[] {
  return items.filter(item => item.page === page);
}

/** A row's text: a few words before, the change in full, a few words after. */
function rowText(hunk: ChangeHunk): string {
  return `${lastWords(hunk.before, ROW_CONTEXT_WORDS)}${segmentsText(hunk.segments)}${firstWords(
    hunk.after,
    ROW_CONTEXT_WORDS,
  )}`;
}

/** A To decide text's state for its pen text: being recognized until its text is known. */
function penStatusOf(state: PenTextState | undefined): PenDetail['status'] {
  if (!state || state.status === 'recognizing' || state.status === 'waiting') {
    return 'recognizing';
  }
  return state.status === 'done' ? 'ready' : state.status;
}

/** The text a snippet has now: the correction, else the recognition. */
function penTextNow(state: PenTextState | undefined): string {
  return state ? (state.correctedText ?? state.text).trim() : '';
}

function HunkRow({
  hunk,
  page,
  marker,
  height,
  selected,
  onPress,
  onDrop,
  disabled,
}: {
  hunk: ChangeHunk;
  /** Shown before the place when the note has several pages. */
  page: number | null;
  /** The number on the page in a circle (new text), or the kind's symbol (other marks). */
  marker: {circled: boolean; text: string; copy: boolean};
  height: number;
  selected: boolean;
  onPress: () => void;
  onDrop: (() => void) | null;
  disabled: boolean;
}): React.JSX.Element {
  return (
    <View style={[styles.row, {height}, selected && styles.rowSelected]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{selected}}
        accessibilityLabel={`${hunk.label}, ${hunk.meta}`}
        onPress={onPress}
        style={styles.rowMain}>
        <Text style={marker.circled ? styles.number : styles.symbol}>{marker.text}</Text>
        <View style={styles.rowBody}>
          <Text style={styles.kind}>{marker.copy ? `${hunk.label} · copy` : hunk.label}</Text>
          <Text style={styles.rowText}>
            {lastWords(hunk.before, ROW_CONTEXT_WORDS)}
            {renderSegments(hunk.segments)}
            {firstWords(hunk.after, ROW_CONTEXT_WORDS)}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {page !== null ? `p.${page + 1} · ${hunk.meta}` : hunk.meta}
          </Text>
        </View>
      </Pressable>
      {onDrop ? <PillButton size="small" label="Drop" onPress={onDrop} disabled={disabled} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tab: {
    flex: 1,
  },
  pageBody: {
    flex: 1,
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.sm,
  },
  tabs: {
    marginHorizontal: SPACING.xl,
    marginTop: SPACING.sm,
  },
  columns: {
    flex: 1,
    flexDirection: 'row',
  },
  list: {
    flex: 1.25,
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.base,
    paddingBottom: SPACING.sm,
    borderRightWidth: 1,
    borderRightColor: COLORS.border,
  },
  side: {
    flex: 1,
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.base,
    paddingBottom: SPACING.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    borderWidth: ROW_BORDER,
    borderColor: 'transparent',
    borderBottomColor: COLORS.border,
    borderRadius: RADII.md,
  },
  rowSelected: {
    borderColor: COLORS.accent,
    borderBottomColor: COLORS.accent,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.md,
  },
  number: {
    width: 32,
    height: 32,
    borderWidth: 2,
    borderColor: COLORS.muted,
    borderRadius: 16,
    textAlign: 'center',
    lineHeight: 28,
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  symbol: {
    width: 32,
    textAlign: 'center',
    lineHeight: 32,
    fontSize: FONT.medium,
    fontWeight: '700',
    color: COLORS.text,
  },
  rowBody: {
    flex: 1,
  },
  kind: {
    fontSize: FONT.small - 2,
    lineHeight: LINE_HEIGHT.small,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: COLORS.muted,
  },
  rowText: {
    fontSize: FONT.medium,
    lineHeight: LINE_HEIGHT.medium,
    color: COLORS.text,
  },
  meta: {
    fontSize: FONT.small,
    lineHeight: LINE_HEIGHT.small,
    color: COLORS.muted,
  },
});
