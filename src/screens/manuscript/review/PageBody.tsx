/**
 * The Review's page (technical-design-page-review.md §5.2, §17; technical-design-page-workspace.md
 * §4.4): the page as it will read after Apply, drawn by the plugin. Each paragraph is measured in
 * NOTE's own text layout and each measured line drawn as its own one-line `Text` at its measured
 * place, so line breaks are NOTE's. New text bold, swapped words italic, handwriting not read yet
 * as a grey placeholder, underlines beside removed text. No page frame: the text starts a fixed
 * distance from the left edge, and every sign - the changes (the pen edit's number or the mark's
 * shape, at most three and "+n"), "?" and the note signs - sits in one column right after the
 * text, where the panel opens over them (`renderPanel`). A tap on a sign opens it; a tap on a
 * line opens the line's first change; a tap in the left margin, the paragraph beside it. The open
 * item's sign is filled.
 */
import React, {useEffect, useMemo, useState} from 'react';
import {Pressable, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent} from 'react-native';
import {getEditMarkerCalibration} from '../../../actions/markerCalibration';
import {measurePageView, notePageSize, type MeasuredParagraph} from '../../../actions/pageViewMeasure';
import type {EditMarkerPreview} from '../../../domain/markerTypes';
import {columnSigns, FRAME, lineHit, pageFrame, type ColumnSign, type FrameLine, type PageFrame} from '../../../domain/pageView/pageFrame';
import {pageDecide, type PageDecide} from '../../../domain/pageView/pageDecide';
import {hitTest, type Hit, type PlacedSign} from '../../../domain/pageView/pageViewHits';
import {pageViewInputOf} from '../../../domain/pageView/pageViewInput';
import {lineChanges, scaleLine, toLines, type ViewLine} from '../../../domain/pageView/pageViewLines';
import {gapUnderlines, underlineSegments, type DrawnSegment, type TextRange} from '../../../domain/pageView/marginSigns';
import {buildPageView, placeMarginSigns, placePageView, viewText, type ViewParagraph} from '../../../domain/pageView/pageViewModel';
import {getSettings} from '../../../storage/settingsFile';
import MarkSign from '../../../ui/MarkSign';
import NoteSign from '../../../ui/NoteSign';
import {COLORS, FONT} from '../../../ui/theme';
import {requestEinkRefresh} from '../../../utils/screenRefresh';
import {startTiming} from '../../../utils/perf';

const MIN_FONT = 6;
/** The To decide block under the text: its heading and each row, in dp. */
const DECIDE_HEAD = 40;
const DECIDE_ROW = 44;
/** Half the side of a sign's tap square, in dp (requirements §2.4: ~44 dp). */
const TOLERANCE = {sign: 22, line: 0, gap: 0};

interface Props {
  notePath: string;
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

type Measured = {page: number; size: {width: number; height: number}; byId: Map<string, MeasuredParagraph>};

export default function PageBody({
  notePath,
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
  const [measured, setMeasured] = useState<Measured | null>(null);
  const data = useMemo(() => (preview ? pageViewInputOf(preview) : null), [preview]);
  const paragraphs = useMemo(() => (data ? buildPageView(data) : []), [data]);

  useEffect(() => {
    let live = true;
    if (!data) {
      setMeasured(null);
      return;
    }
    (async () => {
      const size = await notePageSize(notePath, page);
      const byId = await measurePageView(paragraphs, getEditMarkerCalibration(), page);
      if (live) {
        setMeasured({page, size, byId});
        requestEinkRefresh();
      }
    })().catch(error => console.warn('[PageView] measuring failed', String(error)));
    return () => {
      live = false;
    };
  }, [data, notePath, page, paragraphs]);

  const onLayout = (event: LayoutChangeEvent) => {
    const {width, height} = event.nativeEvent.layout;
    setRoom(prev => (prev && prev.width === width && prev.height === height ? prev : {width, height}));
  };

  if (!preview || (data && (!measured || measured.page !== page))) {
    return <Centered onLayout={onLayout} text={preview ? `Drawing page ${page + 1}…` : `Reading page ${page + 1}…`} />;
  }
  if (!data) {
    return <Centered onLayout={onLayout} text={`Reading page ${page + 1}…`} />;
  }
  if (paragraphs.length === 0 || !measured) {
    return <Centered onLayout={onLayout} text="No text on this page." />;
  }
  return (
    <View style={styles.body} onLayout={onLayout}>
      {room ? (
        <DrawnPage
          paragraphs={paragraphs}
          data={data}
          measured={measured}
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

type Layout = {
  frame: PageFrame;
  /** Each paragraph's lines in dp, relative to the paragraph's origin. */
  lines: Map<string, ViewLine[]>;
  origins: Map<string, {x: number; y: number; height: number}>;
  /** The words underlined beside removed text, per paragraph, in its text. */
  underlines: Map<string, TextRange[]>;
  /** Every drawn line on the screen with its changes (for taps on a line). */
  frameLines: FrameLine[];
  signs: ColumnSign[];
  decide: PageDecide;
};

function layoutOf(
  paragraphs: ViewParagraph[],
  data: NonNullable<ReturnType<typeof pageViewInputOf>>,
  measured: Measured,
  room: {width: number; height: number},
): Layout {
  const heights = new Map([...measured.byId].map(([id, item]) => [id, item.height]));
  const placed = placePageView(paragraphs, heights, getSettings().layout, measured.size);
  const topOf = (paragraph: ViewParagraph) => placed.tops.get(paragraph.id) ?? paragraph.rect.top;
  const bounds = {
    left: Math.min(...paragraphs.map(paragraph => paragraph.rect.left)),
    right: Math.max(...paragraphs.map(paragraph => paragraph.rect.right)),
    top: Math.min(...paragraphs.map(topOf)),
    bottom: Math.max(...paragraphs.map(paragraph => topOf(paragraph) + (heights.get(paragraph.id) ?? 0))),
  };
  const decide = pageDecide(data.toDecide);
  const shownRows = decide.rows.length;
  const frame = pageFrame(bounds, room, shownRows > 0 ? DECIDE_HEAD + shownRows * DECIDE_ROW : 0);
  const {scale} = frame;
  const lines = new Map<string, ViewLine[]>();
  const origins = new Map<string, {x: number; y: number; height: number}>();
  const underlines = new Map<string, TextRange[]>();
  const frameLines: FrameLine[] = [];
  paragraphs.forEach(paragraph => {
    const measurement = measured.byId.get(paragraph.id)?.measurement;
    const scaled = measurement ? toLines(paragraph, measurement).map(line => scaleLine(line, scale)) : [];
    const origin = {
      x: frame.offsetX + paragraph.rect.left * scale,
      y: frame.offsetY + topOf(paragraph) * scale,
      height: (heights.get(paragraph.id) ?? 0) * scale,
    };
    lines.set(paragraph.id, scaled);
    origins.set(paragraph.id, origin);
    if (paragraph.gaps.length > 0) {
      const text = viewText(paragraph);
      underlines.set(paragraph.id, paragraph.gaps.flatMap(gap => gapUnderlines(text, gap.index)));
    }
    if (scaled.length === 0) {
      // Not measured: its signs beside its first line, its changes in text order.
      const opIds = [...new Set([...paragraph.segments.map(segment => segment.op), ...paragraph.gaps.map(gap => gap.opId)].filter((op): op is string => !!op))];
      frameLines.push({top: origin.y, bottom: origin.y + Math.max(FRAME.sign, origin.height), opIds});
      return;
    }
    // A change over several lines has its sign beside its first line only.
    const signed = new Set<string>();
    scaled.forEach(line => {
      const opIds = lineChanges(line).filter(opId => !signed.has(opId));
      opIds.forEach(opId => signed.add(opId));
      frameLines.push({top: origin.y + line.top, bottom: origin.y + line.bottom, opIds});
    });
  });
  const inline = data.toDecide.filter(item => decide.inline.includes(item.key));
  const others = placeMarginSigns(paragraphs, placed, heights, inline, data.notes).map(sign => ({
    kind: sign.kind,
    key: sign.key,
    y: frame.offsetY + sign.y * scale,
  }));
  return {frame, lines, origins, underlines, frameLines, signs: columnSigns(frameLines, others, frame.columnX), decide};
}

function DrawnPage({
  paragraphs,
  data,
  measured,
  room,
  current,
  onOpen,
  renderPanel,
  onLines,
  onParagraph,
  paragraphUuid,
}: {
  paragraphs: ViewParagraph[];
  data: NonNullable<ReturnType<typeof pageViewInputOf>>;
  measured: Measured;
  room: {width: number; height: number};
  current: Props['current'];
  onOpen: (hit: Hit) => void;
  renderPanel: Props['renderPanel'];
  onLines: Props['onLines'];
  onParagraph: Props['onParagraph'];
  paragraphUuid: string | null;
}): React.JSX.Element {
  const layout = useMemo(() => {
    const end = startTiming('pageView.layout', {paragraphs: paragraphs.length});
    const result = layoutOf(paragraphs, data, measured, room);
    end();
    return result;
  }, [paragraphs, data, measured, room]);
  useEffect(() => {
    onLines?.(layout.frameLines.map(line => line.opIds).filter(opIds => opIds.length > 0));
  }, [layout, onLines]);
  const targets: PlacedSign[] = layout.signs.map(sign => ({
    kind: sign.kind === 'more' ? 'change' : sign.kind,
    key: sign.key,
    x: sign.x,
    y: sign.y,
  }));
  const onPress = (event: GestureResponderEvent) => {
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
    const opId = point.x < layout.frame.columnX - FRAME.sign / 2 ? lineHit(layout.frameLines, point.y) : null;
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
  const markedAt = marked ? layout.origins.get(marked.id) : undefined;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable onPress={onPress} style={StyleSheet.absoluteFill} accessibilityLabel="The page as it will read">
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {markedAt ? (
            <View style={[styles.abs, styles.paragraphBar, {left: FRAME.textLeft - 16, top: markedAt.y, height: Math.max(markedAt.height, FRAME.sign)}]} />
          ) : null}
          {paragraphs.map(paragraph => (
            <Paragraph
              key={paragraph.id}
              paragraph={paragraph}
              lines={layout.lines.get(paragraph.id) ?? []}
              origin={layout.origins.get(paragraph.id) as {x: number; y: number; height: number}}
              scale={layout.frame.scale}
              underlines={layout.underlines.get(paragraph.id) ?? []}
            />
          ))}
          {layout.signs.map(sign => (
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
      {layout.decide.rows.length > 0 ? (
        <DecideBlock
          decide={layout.decide}
          top={layout.frame.textBottom + SPACING_BLOCK}
          width={layout.frame.panelX - FRAME.textLeft}
          columnX={layout.frame.columnX}
          current={current?.kind === 'decide' ? current.id : null}
          onOpen={key => onOpen({kind: 'decide', key})}
        />
      ) : null}
      {renderPanel ? renderPanel(layout.frame) : null}
    </View>
  );
}

const SPACING_BLOCK = 12;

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
  lines,
  origin,
  scale,
  underlines,
}: {
  paragraph: ViewParagraph;
  lines: ViewLine[];
  origin: {x: number; y: number; height: number};
  scale: number;
  underlines: TextRange[];
}): React.JSX.Element {
  const fontSize = Math.max(MIN_FONT, paragraph.fontSize * scale);
  const base = [
    styles.text,
    {fontSize},
    paragraph.region === 'aside' ? styles.aside : null,
    paragraph.bold || paragraph.heading ? styles.bold : null,
  ];
  return lines.length === 0 ? (
    <Text style={[base, styles.abs, {left: origin.x, top: origin.y, width: (paragraph.rect.right - paragraph.rect.left) * scale}]}>
      {renderView(underlineSegments(paragraph.segments, underlines))}
    </Text>
  ) : (
    <>
      {lines.map(line => (
        <Text
          key={`${paragraph.id}:${line.index}`}
          numberOfLines={1}
          style={[base, styles.abs, {left: origin.x + line.left, top: origin.y + line.top}]}>
          {renderView(underlineSegments(line.segments, underlines, line.start))}
        </Text>
      ))}
    </>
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
