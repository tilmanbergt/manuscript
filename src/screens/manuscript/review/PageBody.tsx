/**
 * The Review's page (technical-design-page-review.md §5.2, §17; technical-design-page-workspace.md
 * §4.4, §14): the page as it will read after Apply, as one column of text. Every paragraph starts
 * at the same left edge, wraps in the same width with the note's own line breaks, and has the
 * same gap to the next; sizes follow the paragraph's size relative to the page's body text
 * (`domain/pageView/flowLines.ts`). A full page shrinks once to fit and grows back when the page is read again. All text is drawn in the
 * regular weight, also what is bold in the note: bold marks new text only. Swapped words
 * italic, handwriting not read yet as a grey placeholder, underlines beside removed text. Once the
 * text layout reports its lines, every sign - the changes (the pen edit's number or the mark's
 * shape, at most three and "+n"), "?" and the note signs - goes into one column right after the
 * text, where the panel opens over them (`renderPanel`). A tap on a sign opens it; a tap on a
 * line opens the line's first change; a tap in the left margin, the paragraph beside it. The open
 * item's sign is filled.
 */
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent} from 'react-native';
import type {EditMarkerPreview} from '../../../domain/markerTypes';
import {bodySizeOf, FLOW, flowFontSize, flowRanges, rangeChanges} from '../../../domain/pageView/flowLines';
import {columnSigns, FRAME, flowFrame, lineHit, type ColumnSign, type FrameLine, type PageFrame} from '../../../domain/pageView/pageFrame';
import {pageDecide, type PageDecide} from '../../../domain/pageView/pageDecide';
import {hitTest, type Hit, type PlacedSign} from '../../../domain/pageView/pageViewHits';
import {pageViewInputOf} from '../../../domain/pageView/pageViewInput';
import {gapUnderlines, underlineSegments, type DrawnSegment} from '../../../domain/pageView/marginSigns';
import {buildPageView, placeMarginSigns, viewText, type ViewParagraph} from '../../../domain/pageView/pageViewModel';
import MarkSign from '../../../ui/MarkSign';
import NoteSign from '../../../ui/NoteSign';
import {COLORS, FONT} from '../../../ui/theme';
import {requestEinkRefresh} from '../../../utils/screenRefresh';
import {startTiming} from '../../../utils/perf';

/** The To decide block under the text: its heading and each row, in dp. */
const DECIDE_HEAD = 40;
const DECIDE_ROW = 44;
/** Half the side of a sign's tap square, in dp (requirements §2.4: ~44 dp). */
const TOLERANCE = {sign: 22, line: 0, gap: 0};

interface Props {
  page: number;
  /** The page's reading; null while it is read. */
  preview: EditMarkerPreview | null;
  /** The open change (op id), To decide item or note (their keys on the page): its sign is filled. */
  current: {kind: Hit['kind']; id: string} | null;
  onOpen: (hit: Hit) => void;
  /** The panel, drawn over the sign column once the page's frame is known. */
  renderPanel?: (frame: PageFrame) => React.ReactNode;
  /** The changes of each drawn line (the panel's switches between changes on one line). */
  onLines?: (lines: string[][]) => void;
  /** A tap in the left margin beside a paragraph of the page (its textbox uuid). */
  onParagraph?: (uuid: string) => void;
  /** The paragraph open in the panel: a bar beside it in the left margin. */
  paragraphUuid?: string | null;
}

export default function PageBody({
  page,
  preview,
  current,
  onOpen,
  renderPanel,
  onLines,
  onParagraph,
  paragraphUuid = null,
}: Props): React.JSX.Element {
  const [room, setRoom] = useState<{width: number; height: number} | null>(null);
  const data = useMemo(() => (preview ? pageViewInputOf(preview) : null), [preview]);
  const paragraphs = useMemo(() => (data ? buildPageView(data) : []), [data]);

  const onLayout = (event: LayoutChangeEvent) => {
    const {width, height} = event.nativeEvent.layout;
    setRoom(prev => (prev && prev.width === width && prev.height === height ? prev : {width, height}));
  };

  if (!preview || !data) {
    return <Centered onLayout={onLayout} text={`Reading page ${page + 1}…`} />;
  }
  if (paragraphs.length === 0) {
    // A page without text can still hold something to decide (tagged text waiting for a place,
    // a comment without a paragraph): listed under the hint, opened in the panel as anywhere else.
    if (data.toDecide.length === 0) {
      return <Centered onLayout={onLayout} text="No text on this page." />;
    }
    return (
      <View style={styles.body} onLayout={onLayout}>
        {room ? <EmptyPage data={data} room={room} current={current} onOpen={onOpen} renderPanel={renderPanel} /> : null}
      </View>
    );
  }
  return (
    <View style={styles.body} onLayout={onLayout}>
      {room ? (
        <DrawnPage
          key={page}
          reading={preview.base}
          paragraphs={paragraphs}
          data={data}
          room={room}
          current={current}
          onOpen={onOpen}
          renderPanel={renderPanel}
          onLines={onLines}
          onParagraph={onParagraph}
          paragraphUuid={paragraphUuid}
        />
      ) : null}
    </View>
  );
}

function Centered({text, onLayout}: {text: string; onLayout: (event: LayoutChangeEvent) => void}): React.JSX.Element {
  return (
    <View style={[styles.body, styles.centered]} onLayout={onLayout}>
      <Text style={styles.hint}>{text}</Text>
    </View>
  );
}

/** A page without text: the hint, every To decide item as a row under it, and the panel. */
function EmptyPage({
  data,
  room,
  current,
  onOpen,
  renderPanel,
}: {
  data: NonNullable<ReturnType<typeof pageViewInputOf>>;
  room: {width: number; height: number};
  current: Props['current'];
  onOpen: (hit: Hit) => void;
  renderPanel: Props['renderPanel'];
}): React.JSX.Element {
  const frame = useMemo(() => flowFrame(room), [room]);
  const decide = useMemo(() => pageDecide(data.toDecide, {allRows: true}), [data.toDecide]);
  const hintBottom = FRAME.textTop + EMPTY_HINT;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Text style={[styles.hint, styles.abs, {left: FRAME.textLeft, top: FRAME.textTop, width: frame.panelX - FRAME.textLeft}]}>No text on this page.</Text>
      <DecideBlock
        decide={decide}
        top={hintBottom + SPACING_BLOCK}
        width={frame.panelX - FRAME.textLeft}
        columnX={frame.columnX}
        current={current?.kind === 'decide' ? current.id : null}
        onOpen={key => onOpen({kind: 'decide', key})}
      />
      {renderPanel ? renderPanel({...frame, textBottom: hintBottom}) : null}
    </View>
  );
}

/** What the text layout reported for a paragraph: its top and height in the column, its lines. */
type Flowed = {y: number; height: number; lines: Array<{text: string; y: number; height: number}> | null};

type Layout = {
  frame: PageFrame;
  origins: Map<string, {x: number; y: number; height: number}>;
  /** Every drawn line on the screen with its changes (for taps on a line). */
  frameLines: FrameLine[];
  signs: ColumnSign[];
  /** The text's height in the column. */
  height: number;
};

function layoutOf(
  paragraphs: ViewParagraph[],
  data: NonNullable<ReturnType<typeof pageViewInputOf>>,
  flowed: Map<string, Flowed>,
  frame: PageFrame,
  decide: PageDecide,
): Layout {
  const origins = new Map<string, {x: number; y: number; height: number}>();
  const frameLines: FrameLine[] = [];
  let height = 0;
  paragraphs.forEach(paragraph => {
    const item = flowed.get(paragraph.id);
    const origin = {x: FRAME.textLeft, y: FRAME.textTop + (item?.y ?? 0), height: item?.height ?? 0};
    origins.set(paragraph.id, origin);
    height = Math.max(height, (item?.y ?? 0) + (item?.height ?? 0));
    const text = viewText(paragraph);
    const lines = item?.lines && item.lines.length > 0 ? item.lines : [{text, y: 0, height: Math.max(FRAME.sign, origin.height)}];
    const ranges = flowRanges(lines.map(line => line.text), text);
    // A change over several lines has its sign beside its first line only.
    const signed = new Set<string>();
    lines.forEach((line, index) => {
      const opIds = rangeChanges(paragraph, ranges[index], index === lines.length - 1).filter(opId => !signed.has(opId));
      opIds.forEach(opId => signed.add(opId));
      frameLines.push({top: origin.y + line.y, bottom: origin.y + line.y + line.height, opIds});
    });
  });
  const tops = new Map([...origins].map(([id, origin]) => [id, origin.y]));
  const heights = new Map([...origins].map(([id, origin]) => [id, origin.height]));
  const inline = data.toDecide.filter(item => decide.inline.includes(item.key));
  const others = placeMarginSigns(paragraphs, {tops, fit: 1, height}, heights, inline, data.notes);
  const textBottom = FRAME.textTop + height;
  return {
    frame: {...frame, textBottom},
    origins,
    frameLines,
    signs: columnSigns(frameLines, others, frame.columnX),
    height,
  };
}

function DrawnPage({
  reading,
  paragraphs,
  data,
  room,
  current,
  onOpen,
  renderPanel,
  onLines,
  onParagraph,
  paragraphUuid,
}: {
  /** The page's analysis: a new one (the page read again) lets a shrunk page grow back. */
  reading: EditMarkerPreview['base'];
  paragraphs: ViewParagraph[];
  data: NonNullable<ReturnType<typeof pageViewInputOf>>;
  room: {width: number; height: number};
  current: Props['current'];
  onOpen: (hit: Hit) => void;
  renderPanel: Props['renderPanel'];
  onLines: Props['onLines'];
  onParagraph: Props['onParagraph'];
  paragraphUuid: string | null;
}): React.JSX.Element {
  const frame = useMemo(() => flowFrame(room), [room]);
  const decide = useMemo(() => pageDecide(data.toDecide), [data.toDecide]);
  const reserve = decide.rows.length > 0 ? DECIDE_HEAD + decide.rows.length * DECIDE_ROW + SPACING_BLOCK : 0;
  const bodySize = useMemo(() => bodySizeOf(paragraphs), [paragraphs]);
  // A full page shrinks once to fit, down to FLOW.minScale.
  const [scale, setScale] = useState(1);
  // What the text layout last reported per paragraph. It reports only when a paragraph's size or
  // place changes, so a reading stays until a new one comes: a text that changes in place (Adjust
  // by a letter) is laid out at once with the places known.
  const [flowed, setFlowed] = useState<Map<string, Flowed> | null>(null);
  const known = useRef(new Map<string, Partial<Flowed>>());
  // A page read again starts at full size again; the next fit waits for the text measured at that
  // size. Not on a new pen text or an Adjust step, so the page doesn't jump while nudging.
  const lastReading = useRef(reading);
  const waitForMeasure = useRef(false);
  useEffect(() => {
    if (reading !== lastReading.current) {
      lastReading.current = reading;
      if (scale !== 1) {
        waitForMeasure.current = true;
        setScale(1);
      }
    }
  }, [reading, scale]);
  const complete = (items: Map<string, Partial<Flowed>>) =>
    paragraphs.every(paragraph => {
      const item = items.get(paragraph.id);
      return item?.y !== undefined && item.lines !== undefined;
    });
  const report = (id: string, part: Partial<Flowed>) => {
    waitForMeasure.current = false;
    known.current.set(id, {...known.current.get(id), ...part});
    if (complete(known.current)) {
      setFlowed(new Map(known.current as Map<string, Flowed>));
      requestEinkRefresh();
    }
  };
  // A new text: laid out again with what is known, if every paragraph is known.
  useEffect(() => {
    if (complete(known.current)) {
      setFlowed(new Map(known.current as Map<string, Flowed>));
    }
    // Only when the paragraphs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paragraphs]);

  const layout = useMemo(() => {
    if (!flowed) {
      return null;
    }
    const end = startTiming('pageView.layout', {paragraphs: paragraphs.length});
    const result = layoutOf(paragraphs, data, flowed, frame, decide);
    end();
    return result;
  }, [data, decide, flowed, frame, paragraphs]);
  useEffect(() => {
    if (!layout) {
      return;
    }
    onLines?.(layout.frameLines.map(line => line.opIds).filter(opIds => opIds.length > 0));
    const available = room.height - FRAME.textTop - reserve;
    // After growing back: the layout measured before is not this size's, wait for the new one.
    if (waitForMeasure.current) {
      return;
    }
    if (layout.height > available && scale > FLOW.minScale) {
      setScale(Math.max(FLOW.minScale, (scale * available) / layout.height));
    }
  }, [layout, onLines, reserve, room.height, scale]);

  const targets: PlacedSign[] = (layout?.signs ?? []).map(sign => ({
    kind: sign.kind === 'more' ? 'change' : sign.kind,
    key: sign.key,
    x: sign.x,
    y: sign.y,
  }));
  const onPress = (event: GestureResponderEvent) => {
    if (!layout) {
      return;
    }
    const point = {x: event.nativeEvent.locationX, y: event.nativeEvent.locationY};
    const hit = hitTest([], targets, point, TOLERANCE);
    if (hit) {
      onOpen(hit);
      return;
    }
    if (point.x < FRAME.textLeft - 4) {
      // The left margin: the paragraph beside the tap.
      const paragraph = paragraphs.find(item => {
        const origin = layout.origins.get(item.id);
        return !!item.uuid && !!origin && point.y >= origin.y && point.y <= origin.y + Math.max(origin.height, FRAME.sign);
      });
      if (paragraph?.uuid) {
        onParagraph?.(paragraph.uuid);
      }
      return;
    }
    const opId = point.x < frame.columnX - FRAME.sign / 2 ? lineHit(layout.frameLines, point.y) : null;
    if (opId) {
      onOpen({kind: 'change', opId});
    }
  };
  const filled = (sign: ColumnSign): boolean => {
    if (!current) {
      return false;
    }
    if (sign.kind === 'change' || sign.kind === 'more') {
      return current.kind === 'change' && (sign.key === current.id || !!sign.opIds?.includes(current.id));
    }
    return current.kind !== 'change' && sign.key === current.id;
  };
  const marked = paragraphUuid ? paragraphs.find(item => item.uuid === paragraphUuid) : undefined;
  const markedAt = marked ? layout?.origins.get(marked.id) : undefined;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable onPress={onPress} style={StyleSheet.absoluteFill} accessibilityLabel="The page as it will read">
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {markedAt ? (
            <View style={[styles.abs, styles.paragraphBar, {left: FRAME.textLeft - 16, top: markedAt.y, height: Math.max(markedAt.height, FRAME.sign)}]} />
          ) : null}
          <View style={[styles.abs, {left: FRAME.textLeft, top: FRAME.textTop, width: frame.textWidth}]}>
            {paragraphs.map((paragraph, index) => (
              <Paragraph
                key={paragraph.id}
                paragraph={paragraph}
                fontSize={flowFontSize(paragraph.fontSize, bodySize, scale)}
                gapBefore={index === 0 ? 0 : FLOW.body * scale * (paragraph.heading ? FLOW.headingGap : FLOW.gap)}
                onPlace={(y, height) => report(paragraph.id, {y, height})}
                onLines={lines => report(paragraph.id, {lines})}
              />
            ))}
          </View>
          {(layout?.signs ?? []).map(sign => (
            <View key={`${sign.kind}:${sign.key}`} style={[styles.abs, {left: sign.x - FRAME.sign / 2, top: sign.y - FRAME.sign / 2}]}>
              {sign.kind === 'change' ? (
                <MarkSign sign={data.signs[sign.key] ?? {type: 'number', label: '?'}} size={FRAME.sign} filled={filled(sign)} />
              ) : sign.kind === 'more' ? (
                <MarkSign sign={{type: 'number', label: `+${sign.opIds?.length ?? 0}`}} size={FRAME.sign} filled={filled(sign)} />
              ) : sign.kind === 'decide' ? (
                <MarkSign sign={{type: 'number', label: '?'}} size={FRAME.sign} filled={filled(sign)} dashed />
              ) : (
                <View style={[styles.noteSign, filled(sign) ? styles.signCurrent : null]}>
                  <NoteSign kind={sign.kind} />
                </View>
              )}
            </View>
          ))}
        </View>
      </Pressable>
      {layout && decide.rows.length > 0 ? (
        <DecideBlock
          decide={decide}
          top={layout.frame.textBottom + SPACING_BLOCK}
          width={frame.panelX - FRAME.textLeft}
          columnX={frame.columnX}
          current={current?.kind === 'decide' ? current.id : null}
          onOpen={key => onOpen({kind: 'decide', key})}
        />
      ) : null}
      {renderPanel && layout ? renderPanel(layout.frame) : null}
    </View>
  );
}

const SPACING_BLOCK = 12;
/** The hint's height on a page without text. */
const EMPTY_HINT = 32;
/**
 * Under the text: what waits for a decision, name and why on the left, its sign right in the
 * column. A tap opens the item; the last row of a long list stands for the rest as well.
 */
function DecideBlock({
  decide,
  top,
  width,
  columnX,
  current,
  onOpen,
}: {
  decide: PageDecide;
  top: number;
  width: number;
  columnX: number;
  current: string | null;
  onOpen: (key: string) => void;
}): React.JSX.Element {
  return (
    <View style={[styles.decide, {top, left: FRAME.textLeft}]}>
      <Text style={[styles.decideHead, {width}]}>To decide on this page · not applied with Apply page</Text>
      {decide.rows.map((row, index) => {
        const last = index === decide.rows.length - 1 && decide.more > 0;
        return (
          <Pressable
            key={row.key}
            accessibilityRole="button"
            accessibilityLabel={`To decide: ${row.text}`}
            onPress={() => onOpen(row.key)}
            style={styles.decideRow}>
            <Text style={[styles.decideText, {width: width - SPACING_BLOCK}]} numberOfLines={1}>
              {row.text}
              <Text style={styles.decideReason}>{` · ${last ? `and ${decide.more} more` : row.reason}`}</Text>
            </Text>
            <View style={[styles.abs, {left: columnX - FRAME.textLeft - FRAME.sign / 2}]}>
              <MarkSign sign={{type: 'number', label: row.sign}} size={FRAME.sign} filled={current === row.key} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function Paragraph({
  paragraph,
  fontSize,
  gapBefore,
  onPlace,
  onLines,
}: {
  paragraph: ViewParagraph;
  fontSize: number;
  gapBefore: number;
  onPlace: (y: number, height: number) => void;
  onLines: (lines: Array<{text: string; y: number; height: number}>) => void;
}): React.JSX.Element {
  const underlines = useMemo(() => {
    if (paragraph.gaps.length === 0) {
      return [];
    }
    const text = viewText(paragraph);
    return paragraph.gaps.flatMap(gap => gapUnderlines(text, gap.index));
  }, [paragraph]);
  return (
    <Text
      style={[
        styles.text,
        {fontSize, marginTop: gapBefore},
        paragraph.region === 'aside' ? styles.aside : null,
      ]}
      onLayout={event => onPlace(event.nativeEvent.layout.y, event.nativeEvent.layout.height)}
      onTextLayout={event => onLines(event.nativeEvent.lines.map(line => ({text: line.text, y: line.y, height: line.height})))}>
      {renderView(underlineSegments(paragraph.segments, underlines))}
    </Text>
  );
}

function renderView(segments: DrawnSegment[]): React.ReactNode {
  return segments.map((segment, index) => (
    <Text
      key={index}
      style={[
        segment.style === 'inserted' ? styles.bold : null,
        segment.style === 'moved' ? styles.italic : null,
        segment.style === 'muted' ? styles.muted : null,
        segment.underline ? styles.underline : null,
      ]}>
      {segment.text}
    </Text>
  ));
}

/** The page's text as one string, for screen readers and tests. */
export function pageViewText(paragraphs: ViewParagraph[]): string {
  return paragraphs.map(viewText).join('\n');
}

const styles = StyleSheet.create({
  paragraphBar: {
    width: 4,
    backgroundColor: COLORS.text,
  },
  body: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  centered: {
    justifyContent: 'center',
  },
  hint: {
    fontSize: FONT.medium,
    color: COLORS.muted,
  },
  abs: {
    position: 'absolute',
  },
  text: {
    color: COLORS.text,
    includeFontPadding: true,
  },
  aside: {
    color: COLORS.muted,
  },
  bold: {
    fontWeight: '700',
  },
  italic: {
    fontStyle: 'italic',
  },
  muted: {
    color: COLORS.muted,
    fontStyle: 'italic',
  },
  underline: {
    textDecorationLine: 'underline',
  },
  decide: {
    position: 'absolute',
    right: 0,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  decideHead: {
    height: DECIDE_HEAD,
    lineHeight: DECIDE_HEAD,
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  decideRow: {
    height: DECIDE_ROW,
    justifyContent: 'center',
  },
  decideText: {
    fontSize: FONT.small,
    color: COLORS.text,
  },
  decideReason: {
    color: COLORS.muted,
  },
  noteSign: {
    transform: [{scale: 0.75}],
  },
  signCurrent: {
    borderWidth: 1.5,
    borderColor: COLORS.text,
    borderRadius: 16,
  },
});
