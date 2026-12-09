/**
 * The Review's page view (technical-design-page-review.md §5.2, §5.3, §16): the page as it will
 * read after Apply, drawn by the plugin. Each paragraph is measured in NOTE's own text layout and
 * each measured line drawn as its own one-line `Text` at its measured place, so line breaks are
 * NOTE's. New text bold, swapped words italic, handwriting not read yet as a grey placeholder.
 * Nothing is drawn over the text: a line with changes gets a short bar in the left margin, and
 * with two or more changes a numbered circle per change beside it (left to right as on the line);
 * the current change's marker is filled. "?" for To decide items and the note signs sit in the
 * right margin. Only the margin is tapped: a marker opens its change, a sign its item.
 */
import React, {useEffect, useMemo, useState} from 'react';
import {Pressable, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent} from 'react-native';
import {getEditMarkerCalibration} from '../../../actions/markerCalibration';
import {measurePageView, notePageSize, type MeasuredParagraph} from '../../../actions/pageViewMeasure';
import type {EditMarkerPreview} from '../../../domain/markerTypes';
import {hitTest, type Hit, type PlacedSign} from '../../../domain/pageView/pageViewHits';
import {pageViewInputOf} from '../../../domain/pageView/pageViewInput';
import {lineChanges, scaleLine, toLines, type ViewLine} from '../../../domain/pageView/pageViewLines';
import {buildPageView, placeMarginSigns, placePageView, viewText, type ViewParagraph} from '../../../domain/pageView/pageViewModel';
import {getSettings} from '../../../storage/settingsFile';
import NoteSign from '../../../ui/NoteSign';
import {COLORS, FONT} from '../../../ui/theme';
import {requestEinkRefresh} from '../../../utils/screenRefresh';
import {startTiming} from '../../../utils/perf';

const MIN_FONT = 6;
/** Room left of the page box for the change markers, right of it for "?" and the note signs, in dp. */
const LEFT = 72;
const RIGHT = 40;
/** A change marker's circle, and the bar beside the line. */
const CIRCLE = 22;
const BAR_X = -10;
/** Half the side of a margin target's tap square, in dp (requirements §2.4: ~44 dp). */
const TOLERANCE = {sign: 22, line: 0, gap: 0};

interface Props {
  notePath: string;
  page: number;
  /** The page's reading; null while it is read. */
  preview: EditMarkerPreview | null;
  /** The change (op id), To decide item or note (key) to frame. */
  current: {kind: Hit['kind']; id: string} | null;
  onOpen: (hit: Hit) => void;
}

type Measured = {page: number; size: {width: number; height: number}; byId: Map<string, MeasuredParagraph>};

export default function PageBody({notePath, page, preview, current, onOpen}: Props): React.JSX.Element {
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

type Marker = {opId: string; x: number; y: number; number: number | null};

type Layout = {
  scale: number;
  pageWidth: number;
  pageHeight: number;
  /** Each paragraph's lines in dp, relative to the paragraph's origin. */
  lines: Map<string, ViewLine[]>;
  origins: Map<string, {x: number; y: number; height: number}>;
  /** Bars beside the lines with changes, in page-box dp. */
  bars: Array<{key: string; y: number; height: number; opIds: string[]}>;
  markers: Marker[];
  signs: PlacedSign[];
};

function layoutOf(
  paragraphs: ViewParagraph[],
  data: NonNullable<ReturnType<typeof pageViewInputOf>>,
  measured: Measured,
  room: {width: number; height: number},
): Layout {
  const heights = new Map([...measured.byId].map(([id, item]) => [id, item.height]));
  const placed = placePageView(paragraphs, heights, getSettings().layout, measured.size);
  const scale = Math.min((room.width - LEFT - RIGHT) / measured.size.width, room.height / placed.height);
  const lines = new Map<string, ViewLine[]>();
  const origins = new Map<string, {x: number; y: number; height: number}>();
  const bars: Layout['bars'] = [];
  const markers: Marker[] = [];
  paragraphs.forEach(paragraph => {
    const measurement = measured.byId.get(paragraph.id)?.measurement;
    const scaled = measurement ? toLines(paragraph, measurement).map(line => scaleLine(line, scale)) : [];
    const origin = {
      x: paragraph.rect.left * scale,
      y: (placed.tops.get(paragraph.id) ?? paragraph.rect.top) * scale,
      height: (heights.get(paragraph.id) ?? 0) * scale,
    };
    lines.set(paragraph.id, scaled);
    origins.set(paragraph.id, origin);
    if (scaled.length === 0) {
      // Not measured: one bar beside the whole paragraph, its changes in text order.
      const opIds = [...new Set([...paragraph.segments.map(segment => segment.op), ...paragraph.gaps.map(gap => gap.opId)].filter((op): op is string => !!op))];
      if (opIds.length > 0) {
        bars.push({key: paragraph.id, y: origin.y, height: Math.max(origin.height, CIRCLE), opIds});
      }
      return;
    }
    scaled.forEach(line => {
      const opIds = lineChanges(line);
      if (opIds.length > 0) {
        bars.push({key: `${paragraph.id}:${line.index}`, y: origin.y + line.top, height: line.bottom - line.top, opIds});
      }
    });
  });
  bars.forEach(bar => {
    const middle = bar.y + bar.height / 2;
    if (bar.opIds.length === 1) {
      markers.push({opId: bar.opIds[0], x: BAR_X - 8, y: middle, number: null});
      return;
    }
    // Numbered circles right to left from the bar, so the first change is the leftmost.
    bar.opIds.forEach((opId, index) => {
      const fromBar = bar.opIds.length - index;
      markers.push({opId, x: BAR_X - 6 - (fromBar - 0.5) * CIRCLE, y: middle, number: index + 1});
    });
  });
  const pageWidth = measured.size.width * scale;
  const signs: PlacedSign[] = [
    ...markers.map(marker => ({kind: 'change' as const, key: marker.opId, x: marker.x, y: marker.y})),
    ...placeMarginSigns(paragraphs, placed, heights, data.toDecide, data.notes).map(sign => ({
      kind: sign.kind,
      key: sign.key,
      x: pageWidth + RIGHT / 2,
      y: sign.y * scale,
    })),
  ];
  return {scale, pageWidth, pageHeight: placed.height * scale, lines, origins, bars, markers, signs};
}

function DrawnPage({
  paragraphs,
  data,
  measured,
  room,
  current,
  onOpen,
}: {
  paragraphs: ViewParagraph[];
  data: NonNullable<ReturnType<typeof pageViewInputOf>>;
  measured: Measured;
  room: {width: number; height: number};
  current: Props['current'];
  onOpen: (hit: Hit) => void;
}): React.JSX.Element {
  const layout = useMemo(() => {
    const end = startTiming('pageView.layout', {paragraphs: paragraphs.length});
    const result = layoutOf(paragraphs, data, measured, room);
    end();
    return result;
  }, [paragraphs, data, measured, room]);
  const onPress = (event: GestureResponderEvent) => {
    // The page box's own coordinates: everything inside ignores touches.
    const point = {x: event.nativeEvent.locationX - LEFT, y: event.nativeEvent.locationY};
    const hit = hitTest([], layout.signs, point, TOLERANCE);
    if (hit) {
      onOpen(hit);
    }
  };
  const currentOp = current?.kind === 'change' ? current.id : null;
  return (
    <Pressable
      onPress={onPress}
      style={{width: layout.pageWidth + LEFT + RIGHT, height: layout.pageHeight}}
      accessibilityLabel="The page as it will read">
      <View pointerEvents="none" style={[styles.page, {left: LEFT, width: layout.pageWidth, height: layout.pageHeight}]}>
        {paragraphs.map(paragraph => (
          <Paragraph
            key={paragraph.id}
            paragraph={paragraph}
            lines={layout.lines.get(paragraph.id) ?? []}
            origin={layout.origins.get(paragraph.id) as {x: number; y: number; height: number}}
            scale={layout.scale}
          />
        ))}
      </View>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {layout.bars.map(bar => (
          <View
            key={`bar:${bar.key}`}
            style={[
              styles.bar,
              bar.opIds.length === 1 && bar.opIds[0] === currentOp ? styles.barCurrent : null,
              {left: LEFT + BAR_X, top: bar.y, height: bar.height},
            ]}
          />
        ))}
        {layout.markers
          .filter(marker => marker.number !== null)
          .map(marker => {
            const chosen = marker.opId === currentOp;
            return (
              <Text
                key={`marker:${marker.opId}:${marker.y}`}
                style={[
                  styles.circle,
                  chosen ? styles.circleCurrent : null,
                  {left: LEFT + marker.x - CIRCLE / 2, top: marker.y - CIRCLE / 2},
                ]}>
                {marker.number}
              </Text>
            );
          })}
        {layout.signs
          .filter(sign => sign.kind !== 'change')
          .map(sign => {
            const framed = current && current.kind !== 'change' && current.id === sign.key;
            const at = {left: LEFT + sign.x - 16, top: sign.y - 16};
            return sign.kind === 'decide' ? (
              <Text key={`decide:${sign.key}`} style={[styles.sign, at, framed ? styles.signCurrent : null]}>
                ?
              </Text>
            ) : (
              <View key={`note:${sign.key}`} style={[styles.noteSign, at, framed ? styles.signCurrent : null]}>
                <NoteSign kind={sign.kind as 'comment' | 'image'} />
              </View>
            );
          })}
      </View>
    </Pressable>
  );
}

function Paragraph({
  paragraph,
  lines,
  origin,
  scale,
}: {
  paragraph: ViewParagraph;
  lines: ViewLine[];
  origin: {x: number; y: number; height: number};
  scale: number;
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
      {renderView(paragraph.segments)}
    </Text>
  ) : (
    <>
      {lines.map(line => (
        <Text
          key={`${paragraph.id}:${line.index}`}
          numberOfLines={1}
          style={[base, styles.abs, {left: origin.x + line.left, top: origin.y + line.top}]}>
          {renderView(line.segments)}
        </Text>
      ))}
    </>
  );
}

function renderView(segments: ViewParagraph['segments']): React.ReactNode {
  return segments.map((segment, index) => (
    <Text
      key={index}
      style={[
        segment.style === 'inserted' ? styles.bold : null,
        segment.style === 'moved' ? styles.italic : null,
        segment.style === 'muted' ? styles.muted : null,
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
  body: {
    flex: 1,
    alignItems: 'center',
  },
  centered: {
    justifyContent: 'center',
  },
  hint: {
    fontSize: FONT.medium,
    color: COLORS.muted,
  },
  page: {
    position: 'absolute',
    top: 0,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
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
  bar: {
    position: 'absolute',
    width: 3,
    backgroundColor: COLORS.text,
  },
  barCurrent: {
    width: 7,
    marginLeft: -2,
  },
  circle: {
    position: 'absolute',
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    borderWidth: 1.5,
    borderColor: COLORS.text,
    textAlign: 'center',
    lineHeight: CIRCLE - 3,
    fontSize: FONT.small - 3,
    color: COLORS.text,
    overflow: 'hidden',
  },
  circleCurrent: {
    backgroundColor: COLORS.text,
    color: COLORS.background,
    fontWeight: '700',
  },
  sign: {
    position: 'absolute',
    width: 32,
    height: 32,
    textAlign: 'center',
    lineHeight: 32,
    fontSize: FONT.small,
    fontWeight: '700',
    color: COLORS.text,
  },
  noteSign: {
    position: 'absolute',
    transform: [{scale: 0.75}],
  },
  signCurrent: {
    borderWidth: 1.5,
    borderColor: COLORS.text,
    borderRadius: 16,
  },
});
