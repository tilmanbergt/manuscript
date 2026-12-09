/**
 * The Review's page view (technical-design-page-review.md §5.2, §5.3): the page as it will read
 * after Apply, drawn by the plugin. Each paragraph is measured in NOTE's own text layout and each
 * measured line drawn as its own one-line `Text` at its measured place, so line breaks are NOTE's
 * and a tap is mapped exactly to a line. New text bold, swapped words italic, the place of removed
 * text underlined, handwriting not read yet as a grey placeholder; a thin bar beside each changed
 * paragraph, "?" for To decide items in the left margin, note signs in the right one; the current
 * change framed. A tap on a change (or sign) calls `onOpen`; plain text does nothing.
 */
import React, {useEffect, useMemo, useState} from 'react';
import {Pressable, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent} from 'react-native';
import {getEditMarkerCalibration} from '../../../actions/markerCalibration';
import {measurePageView, notePageSize, type MeasuredParagraph} from '../../../actions/pageViewMeasure';
import type {EditMarkerPreview} from '../../../domain/markerTypes';
import {drawnX, hitTest, type Hit, type PlacedLine, type PlacedSign} from '../../../domain/pageView/pageViewHits';
import {pageViewInputOf} from '../../../domain/pageView/pageViewInput';
import {scaleLine, toLines, type ViewLine} from '../../../domain/pageView/pageViewLines';
import {buildPageView, placeMarginSigns, placePageView, viewText, type ViewParagraph} from '../../../domain/pageView/pageViewModel';
import {getSettings} from '../../../storage/settingsFile';
import NoteSign from '../../../ui/NoteSign';
import {COLORS, FONT} from '../../../ui/theme';
import {requestEinkRefresh} from '../../../utils/screenRefresh';
import {startTiming} from '../../../utils/perf';

const MIN_FONT = 6;
/** Room left of the page box for the "?" signs and right of it for the note signs, in dp. */
const MARGIN = 36;
/** Tap tolerances in dp (requirements §2.4). */
const TOLERANCE = {sign: 22, line: 8, gap: 12};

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
  const [drawn, setDrawn] = useState<Record<string, {width: number}>>({});
  const data = useMemo(() => (preview ? pageViewInputOf(preview) : null), [preview]);
  const paragraphs = useMemo(() => (data ? buildPageView(data) : []), [data]);

  useEffect(() => {
    let live = true;
    setDrawn({});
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
          drawn={drawn}
          onDrawn={(key, width) =>
            setDrawn(prev => (prev[key]?.width === width ? prev : {...prev, [key]: {width}}))
          }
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

type Layout = {
  scale: number;
  pageWidth: number;
  pageHeight: number;
  /** Each paragraph's lines in dp, relative to the paragraph's origin. */
  lines: Map<string, ViewLine[]>;
  origins: Map<string, {x: number; y: number; height: number}>;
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
  const scale = Math.min((room.width - 2 * MARGIN) / measured.size.width, room.height / placed.height);
  const lines = new Map<string, ViewLine[]>();
  const origins = new Map<string, {x: number; y: number; height: number}>();
  paragraphs.forEach(paragraph => {
    const measurement = measured.byId.get(paragraph.id)?.measurement;
    lines.set(paragraph.id, measurement ? toLines(paragraph, measurement).map(line => scaleLine(line, scale)) : []);
    origins.set(paragraph.id, {
      x: paragraph.rect.left * scale,
      y: (placed.tops.get(paragraph.id) ?? paragraph.rect.top) * scale,
      height: (heights.get(paragraph.id) ?? 0) * scale,
    });
  });
  const pageWidth = measured.size.width * scale;
  const signs = placeMarginSigns(paragraphs, placed, heights, data.toDecide, data.notes).map(sign => ({
    kind: sign.kind,
    key: sign.key,
    x: sign.kind === 'decide' ? -MARGIN / 2 : pageWidth + MARGIN / 2,
    y: sign.y * scale,
  }));
  return {scale, pageWidth, pageHeight: placed.height * scale, lines, origins, signs};
}

function DrawnPage({
  paragraphs,
  data,
  measured,
  room,
  drawn,
  onDrawn,
  current,
  onOpen,
}: {
  paragraphs: ViewParagraph[];
  data: NonNullable<ReturnType<typeof pageViewInputOf>>;
  measured: Measured;
  room: {width: number; height: number};
  drawn: Record<string, {width: number}>;
  onDrawn: (key: string, width: number) => void;
  current: Props['current'];
  onOpen: (hit: Hit) => void;
}): React.JSX.Element {
  const layout = useMemo(() => {
    const end = startTiming('pageView.layout', {paragraphs: paragraphs.length});
    const result = layoutOf(paragraphs, data, measured, room);
    end();
    return result;
  }, [paragraphs, data, measured, room]);
  const placedLines: PlacedLine[] = paragraphs.flatMap(paragraph => {
    const origin = layout.origins.get(paragraph.id) as {x: number; y: number};
    return (layout.lines.get(paragraph.id) ?? []).map(line => {
      const width = drawn[`${paragraph.id}:${line.index}`]?.width;
      return {
        line,
        originX: origin.x,
        originY: origin.y,
        ...(width ? {drawn: {left: origin.x + line.left, width}} : {}),
      };
    });
  });
  const onPress = (event: GestureResponderEvent) => {
    // The page box's own coordinates: everything inside ignores touches.
    const point = {x: event.nativeEvent.locationX - MARGIN, y: event.nativeEvent.locationY};
    const hit = hitTest(placedLines, layout.signs, point, TOLERANCE);
    if (hit) {
      onOpen(hit);
    }
  };
  return (
    <Pressable onPress={onPress} style={{width: layout.pageWidth + 2 * MARGIN, height: layout.pageHeight}} accessibilityLabel="The page as it will read">
      <View pointerEvents="none" style={[styles.page, {left: MARGIN, width: layout.pageWidth, height: layout.pageHeight}]}>
        {paragraphs.map(paragraph => (
          <Paragraph
            key={paragraph.id}
            paragraph={paragraph}
            lines={layout.lines.get(paragraph.id) ?? []}
            origin={layout.origins.get(paragraph.id) as {x: number; y: number; height: number}}
            scale={layout.scale}
            placedLines={placedLines}
            currentOp={current?.kind === 'change' ? current.id : null}
            onDrawn={onDrawn}
          />
        ))}
      </View>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {layout.signs.map(sign => {
          const framed = current && current.kind !== 'change' && current.id === sign.key;
          const at = {left: MARGIN + sign.x - 16, top: sign.y - 16};
          return sign.kind === 'decide' ? (
            <Text key={`decide:${sign.key}`} style={[styles.sign, at, framed ? styles.signCurrent : null]}>
              ?
            </Text>
          ) : (
            <View key={`note:${sign.key}`} style={[styles.noteSign, at, framed ? styles.signCurrent : null]}>
              <NoteSign kind={sign.kind} />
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
  placedLines,
  currentOp,
  onDrawn,
}: {
  paragraph: ViewParagraph;
  lines: ViewLine[];
  origin: {x: number; y: number; height: number};
  scale: number;
  placedLines: PlacedLine[];
  currentOp: string | null;
  onDrawn: (key: string, width: number) => void;
}): React.JSX.Element {
  const fontSize = Math.max(MIN_FONT, paragraph.fontSize * scale);
  const base = [
    styles.text,
    {fontSize},
    paragraph.region === 'aside' ? styles.aside : null,
    paragraph.bold || paragraph.heading ? styles.bold : null,
  ];
  return (
    <>
      {paragraph.changed ? <View style={[styles.bar, {left: origin.x - 8, top: origin.y, height: Math.max(origin.height, fontSize)}]} /> : null}
      {lines.length === 0 ? (
        <Text style={[base, styles.abs, {left: origin.x, top: origin.y, width: (paragraph.rect.right - paragraph.rect.left) * scale}]}>
          {renderView(paragraph.segments, currentOp)}
        </Text>
      ) : (
        lines.map(line => {
          const key = `${paragraph.id}:${line.index}`;
          const placed = placedLines.find(item => item.line === line);
          return (
            <React.Fragment key={key}>
              <Text
                numberOfLines={1}
                onLayout={(event: LayoutChangeEvent) => onDrawn(key, event.nativeEvent.layout.width)}
                style={[base, styles.abs, {left: origin.x + line.left, top: origin.y + line.top}]}>
                {renderView(line.segments, currentOp)}
              </Text>
              {placed
                ? line.gaps.map(gap => (
                    <View
                      key={`${key}:gap:${gap.opId}`}
                      style={[
                        styles.gap,
                        gap.opId === currentOp ? styles.gapCurrent : null,
                        {left: drawnX(placed, gap.x) - 6, top: origin.y + line.bottom - 3},
                      ]}
                    />
                  ))
                : null}
              {placed && currentOp
                ? line.spans
                    .filter(span => span.opId === currentOp)
                    .map(span => (
                      <View
                        key={`${key}:frame`}
                        style={[
                          styles.frame,
                          {
                            left: drawnX(placed, span.left) - 3,
                            width: drawnX(placed, span.right) - drawnX(placed, span.left) + 6,
                            top: origin.y + line.top - 2,
                            height: line.bottom - line.top + 4,
                          },
                        ]}
                      />
                    ))
                : null}
            </React.Fragment>
          );
        })
      )}
    </>
  );
}

function renderView(segments: ViewParagraph['segments'], currentOp: string | null): React.ReactNode {
  return segments.map((segment, index) => (
    <Text
      key={index}
      style={[
        segment.style === 'inserted' ? styles.bold : null,
        segment.style === 'moved' ? styles.italic : null,
        segment.style === 'muted' ? styles.muted : null,
        segment.op && segment.op === currentOp ? styles.underline : null,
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
  underline: {
    textDecorationLine: 'underline',
  },
  bar: {
    position: 'absolute',
    width: 3,
    backgroundColor: COLORS.text,
  },
  gap: {
    position: 'absolute',
    width: 12,
    height: 2,
    backgroundColor: COLORS.text,
  },
  gapCurrent: {
    height: 4,
  },
  frame: {
    position: 'absolute',
    borderWidth: 1.5,
    borderColor: COLORS.text,
    borderRadius: 3,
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
