/**
 * The Review's page view (technical-design-page-review.md §5.2, §5.3, §16): the page as it will
 * read after Apply, drawn by the plugin. Each paragraph is measured in NOTE's own text layout and
 * each measured line drawn as its own one-line `Text` at its measured place, so line breaks are
 * NOTE's. New text bold, swapped words italic, handwriting not read yet as a grey placeholder.
 * Nothing is drawn over the text but underlines beside removed text: each change has a sign in
 * the left margin of its line (§17), left to right as on the line - the pen edit's number for
 * tagged text, else a small shape of the mark, at most three and "+n"; the current change's sign
 * is filled. "?" for To decide items and the note signs sit in the right margin. Only the margins
 * are tapped: a change's sign opens it, a sign on the right its item.
 */
import React, {useEffect, useMemo, useState} from 'react';
import {Pressable, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent} from 'react-native';
import {getEditMarkerCalibration} from '../../../actions/markerCalibration';
import {measurePageView, notePageSize, type MeasuredParagraph} from '../../../actions/pageViewMeasure';
import type {EditMarkerPreview} from '../../../domain/markerTypes';
import {hitTest, type Hit, type PlacedSign} from '../../../domain/pageView/pageViewHits';
import {pageViewInputOf} from '../../../domain/pageView/pageViewInput';
import {lineChanges, scaleLine, toLines, type ViewLine} from '../../../domain/pageView/pageViewLines';
import {gapUnderlines, lineSigns, underlineSegments, type DrawnSegment, type MarginSign, type TextRange} from '../../../domain/pageView/marginSigns';
import {buildPageView, placeMarginSigns, placePageView, viewText, type ViewParagraph} from '../../../domain/pageView/pageViewModel';
import {getSettings} from '../../../storage/settingsFile';
import MarkSign from '../../../ui/MarkSign';
import NoteSign from '../../../ui/NoteSign';
import {COLORS, FONT} from '../../../ui/theme';
import {requestEinkRefresh} from '../../../utils/screenRefresh';
import {startTiming} from '../../../utils/perf';

const MIN_FONT = 6;
/** Room left of the page box for the change signs (three and "+n"), right of it for "?" and the note signs, in dp. */
const LEFT = 112;
const RIGHT = 40;
/** A change sign's size, the step from one to the next, and the room between the last and the page. */
const SIGN = 22;
const STEP = 26;
const EDGE = 6;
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

/** A change sign: what it opens, the changes it stands for ("+n": several), where, and how it looks. */
type Marker = {key: string; opId: string; opIds: string[]; x: number; y: number; sign: MarginSign};

type Layout = {
  scale: number;
  pageWidth: number;
  pageHeight: number;
  /** Each paragraph's lines in dp, relative to the paragraph's origin. */
  lines: Map<string, ViewLine[]>;
  origins: Map<string, {x: number; y: number; height: number}>;
  /** The words underlined beside removed text, per paragraph, in its text. */
  underlines: Map<string, TextRange[]>;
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
  const underlines = new Map<string, TextRange[]>();
  const markers: Marker[] = [];
  const addSigns = (key: string, opIds: string[], y: number) => {
    const {shown, hidden} = lineSigns(opIds);
    const count = shown.length + (hidden.length > 0 ? 1 : 0);
    const xOf = (index: number) => -(EDGE + (count - index - 0.5) * STEP);
    shown.forEach((opId, index) => {
      markers.push({key: `${key}:${opId}`, opId, opIds: [opId], x: xOf(index), y, sign: data.signs[opId] ?? {type: 'number', label: '?'}});
    });
    if (hidden.length > 0) {
      markers.push({key: `${key}:more`, opId: hidden[0], opIds: hidden, x: xOf(shown.length), y, sign: {type: 'number', label: `+${hidden.length}`}});
    }
  };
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
    if (paragraph.gaps.length > 0) {
      const text = viewText(paragraph);
      underlines.set(paragraph.id, paragraph.gaps.flatMap(gap => gapUnderlines(text, gap.index)));
    }
    if (scaled.length === 0) {
      // Not measured: the signs beside the paragraph's first line, its changes in text order.
      const opIds = [...new Set([...paragraph.segments.map(segment => segment.op), ...paragraph.gaps.map(gap => gap.opId)].filter((op): op is string => !!op))];
      if (opIds.length > 0) {
        addSigns(paragraph.id, opIds, origin.y + SIGN / 2);
      }
      return;
    }
    // A change over several lines has its sign beside its first line only.
    const signed = new Set<string>();
    scaled.forEach(line => {
      const opIds = lineChanges(line).filter(opId => !signed.has(opId));
      opIds.forEach(opId => signed.add(opId));
      if (opIds.length > 0) {
        addSigns(`${paragraph.id}:${line.index}`, opIds, origin.y + (line.top + line.bottom) / 2);
      }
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
  return {scale, pageWidth, pageHeight: placed.height * scale, lines, origins, underlines, markers, signs};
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
            underlines={layout.underlines.get(paragraph.id) ?? []}
          />
        ))}
      </View>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {layout.markers.map(marker => (
          <View key={`marker:${marker.key}`} style={[styles.abs, {left: LEFT + marker.x - SIGN / 2, top: marker.y - SIGN / 2}]}>
            <MarkSign sign={marker.sign} size={SIGN} filled={currentOp !== null && marker.opIds.includes(currentOp)} />
          </View>
        ))}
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
