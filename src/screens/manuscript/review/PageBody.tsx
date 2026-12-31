/**
 * The Review's page (technical-design-page-review.md §5.2, §17; technical-design-page-workspace.md
 * §4.4, §14): the page as it will read after Apply, as one column of text. Every paragraph starts
 * at the same left edge, wraps in the same width with the note's own line breaks, and has the
 * same gap to the next; sizes follow the paragraph's size relative to the page's body text
 * (`domain/pageView/flowLines.ts`). Under the text, every To decide item (`DecideList`). A page
 * that doesn't fit steps down in fixed sizes to a readable minimum; what still doesn't fit goes to
 * a further part of the page, cut after a whole line, with "▾ Below" and "▴ Above" to turn between
 * them (technical-design-page-parts-to-decide.md §3.2, §3.3). When the text changes, the size is
 * found again, unless `holdSize` (a field or Adjust is open). All text is drawn in the
 * regular weight, also what is bold in the note: bold marks new text only. Swapped words
 * italic, handwriting not read yet as a grey placeholder, underlines beside removed text. Once the
 * text layout reports its lines, every sign - the changes (the pen edit's number or the mark's
 * shape, at most three and "+n"), "?" and the note signs - goes into one column right after the
 * text, where the panel opens over them (`renderPanel`). A tap on a sign opens it; a tap on a
 * line opens the line's first change; a tap in the left margin, the paragraph beside it. The open
 * item's sign is filled. The left margin also shows which paragraphs have a thinking page
 * (`ThinkingSigns`).
 */
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent} from 'react-native';
import type {EditMarkerPreview} from '../../../domain/markerTypes';
import {bodySizeOf, estimateFlowHeight, firstStep, fitStep, FLOW, flowFontSize, flowRanges, rangeChanges} from '../../../domain/pageView/flowLines';
import {columnSigns, FRAME, flowFrame, lineHit, type ColumnSign, type FrameLine, type PageFrame} from '../../../domain/pageView/pageFrame';
import {decideRows, type DecideRow} from '../../../domain/pageView/pageDecide';
import {pageParts, partOf, type PagePart} from '../../../domain/pageView/pageParts';
import {hitTest, type Hit, type PlacedSign} from '../../../domain/pageView/pageViewHits';
import {pageViewInputOf} from '../../../domain/pageView/pageViewInput';
import {gapUnderlines, underlineSegments} from '../../../domain/pageView/marginSigns';
import {buildPageView, placeMarginSigns, viewText, type ViewParagraph} from '../../../domain/pageView/pageViewModel';
import MarkSign from '../../../ui/MarkSign';
import NoteSign from '../../../ui/NoteSign';
import TextLink from '../../../ui/TextLink';
import {COLORS, FONT} from '../../../ui/theme';
import {requestEinkRefresh} from '../../../utils/screenRefresh';
import {startTiming} from '../../../utils/perf';
import DecideList from './DecideList';
import ThinkingSigns from './ThinkingSigns';
import {renderView} from './flowText';

const NO_UNSURE: ReadonlySet<string> = new Set();
const NO_SIGNS: ReadonlyMap<string, string[]> = new Map();

/** The line at a part's foot ("▾ Below") and top ("▴ Above"), in dp. */
const PART_LINE = 40;
/** The place under the last paragraph (`foot`), in dp. */
const FOOT_LINE = 52;
/** Where a To decide row's sign sits below the row's top: beside its first line. */
const DECIDE_SIGN_Y = 18;
/** The ring around a sign that can be picked, in dp. */
const RING = FRAME.sign + 12;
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
  /** The signs of thinking pages beside a paragraph, by its textbox uuid. */
  thinkingSigns?: ReadonlyMap<string, string[]>;
  /** A field or Adjust is open: the page keeps its size while the text changes. */
  holdSize?: boolean;
  /** Changes whose place is unsure and not yet said to look right: dashed sign, grey text. */
  unsure?: ReadonlySet<string>;
  /**
   * Pick a mark (technical-design-pick-mark-in-review.md §3): the changes (op ids) and To decide
   * rows (keys) that can be picked. Their lines and rows are framed, their signs ringed, and only
   * they answer a tap; the text itself stays as it is.
   */
  pick?: ReadonlySet<string> | null;
  /** What stands under the page's last paragraph, or on a page without text ("Type here ›"). */
  foot?: React.ReactNode;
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
  thinkingSigns = NO_SIGNS,
  holdSize = false,
  unsure = NO_UNSURE,
  pick = null,
  foot = null,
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
  // A page without text can still hold something to decide (tagged text waiting for a place, a
  // comment without a paragraph): listed under the hint, opened in the panel as anywhere else.
  if (paragraphs.length === 0 && data.toDecide.length === 0) {
    return (
      <Centered onLayout={onLayout} text="No text on this page.">
        {foot}
      </Centered>
    );
  }
  return (
    <View style={styles.body} onLayout={onLayout}>
      {room ? (
        <DrawnPage
          key={page}
          paragraphs={paragraphs}
          data={data}
          room={room}
          current={current}
          onOpen={onOpen}
          renderPanel={renderPanel}
          onLines={onLines}
          onParagraph={onParagraph}
          paragraphUuid={paragraphUuid}
          thinkingSigns={thinkingSigns}
          holdSize={holdSize}
          unsure={unsure}
          pick={pick}
          foot={paragraphs.length > 0 ? foot : null}
        />
      ) : null}
    </View>
  );
}

function Centered({text, onLayout, children}: {text: string; onLayout: (event: LayoutChangeEvent) => void; children?: React.ReactNode}): React.JSX.Element {
  return (
    <View style={[styles.body, styles.centered]} onLayout={onLayout}>
      <Text style={styles.hint}>{text}</Text>
      {children}
    </View>
  );
}

/** What the text layout reported for a paragraph: its top and height in the column, its lines. */
type Flowed = {y: number; height: number; lines: Array<{text: string; y: number; height: number}> | null};

/** The key the To decide heading reports its place under (no item key looks like it). */
const HEADING_KEY = ' heading';

type Layout = {
  frame: PageFrame;
  origins: Map<string, {x: number; y: number; height: number}>;
  /** Every drawn line on the screen with its changes (for taps on a line). */
  frameLines: FrameLine[];
  /** The To decide rows on the screen (the heading counts with the first). */
  decide: Array<{key: string; top: number; bottom: number}>;
  signs: ColumnSign[];
  /** The text's and the list's height in the column. */
  height: number;
  /** Where the place under the last paragraph starts, or null. */
  footTop: number | null;
};

function layoutOf(
  paragraphs: ViewParagraph[],
  data: NonNullable<ReturnType<typeof pageViewInputOf>>,
  rows: DecideRow[],
  flowed: Map<string, Flowed>,
  places: Map<string, {y: number; height: number}>,
  frame: PageFrame,
  withFoot: boolean,
): Layout {
  const origins = new Map<string, {x: number; y: number; height: number}>();
  const frameLines: FrameLine[] = [];
  let textHeight = 0;
  paragraphs.forEach(paragraph => {
    const item = flowed.get(paragraph.id);
    const origin = {x: FRAME.textLeft, y: FRAME.textTop + (item?.y ?? 0), height: item?.height ?? 0};
    origins.set(paragraph.id, origin);
    textHeight = Math.max(textHeight, (item?.y ?? 0) + (item?.height ?? 0));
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
  // The foot is a row like a line, so a part of the page never cuts it.
  const footTop = withFoot ? FRAME.textTop + textHeight : null;
  if (footTop !== null) {
    textHeight += FOOT_LINE;
    frameLines.push({top: footTop, bottom: footTop + FOOT_LINE, opIds: []});
  }
  const heading = places.get(HEADING_KEY);
  const decide = rows.map((row, index) => {
    const place = places.get(row.key) ?? {y: 0, height: 0};
    const top = index === 0 && heading ? heading.y : place.y;
    return {key: row.key, top: FRAME.textTop + top, bottom: FRAME.textTop + place.y + place.height, rowTop: FRAME.textTop + place.y};
  });
  const height = Math.max(textHeight, ...decide.map(row => row.bottom - FRAME.textTop));
  const tops = new Map([...origins].map(([id, origin]) => [id, origin.y]));
  const heights = new Map([...origins].map(([id, origin]) => [id, origin.height]));
  const others = [
    ...placeMarginSigns(paragraphs, {tops, fit: 1, height: textHeight}, heights, [], data.notes),
    ...decide.map(row => ({kind: 'decide' as const, key: row.key, y: row.rowTop + DECIDE_SIGN_Y})),
  ];
  return {
    frame: {...frame, textBottom: FRAME.textTop + height},
    origins,
    frameLines,
    decide: decide.map(({key, top, bottom}) => ({key, top, bottom})),
    signs: columnSigns(frameLines, others, frame.columnX),
    height,
    footTop,
  };
}

/** The parts of a laid-out page in `room` (one when it all fits). */
function partsOf(layout: Layout | null, room: {height: number}): PagePart[] {
  const whole = {top: FRAME.textTop, bottom: room.height};
  if (!layout || FRAME.textTop + layout.height <= room.height) {
    return [whole];
  }
  const rows = [...layout.frameLines.map(line => ({top: line.top, bottom: line.bottom})), ...layout.decide];
  return pageParts(rows, room.height - FRAME.textTop - 2 * PART_LINE);
}

/** Where an item is in the column, to show the part that holds it. */
function placeOf(layout: Layout, current: Props['current']): number | null {
  if (!current) {
    return null;
  }
  if (current.kind === 'change') {
    const line = layout.frameLines.find(item => item.opIds.includes(current.id));
    if (line) {
      return line.top;
    }
  }
  if (current.kind === 'decide') {
    const row = layout.decide.find(item => item.key === current.id);
    if (row) {
      return row.top;
    }
  }
  const sign = layout.signs.find(item => item.key === current.id || !!item.opIds?.includes(current.id));
  return sign ? sign.y : null;
}

function DrawnPage({
  paragraphs,
  data,
  room,
  current,
  onOpen,
  renderPanel,
  onLines,
  onParagraph,
  paragraphUuid,
  thinkingSigns,
  holdSize,
  unsure,
  pick,
  foot,
}: {
  paragraphs: ViewParagraph[];
  data: NonNullable<ReturnType<typeof pageViewInputOf>>;
  room: {width: number; height: number};
  current: Props['current'];
  onOpen: (hit: Hit) => void;
  renderPanel: Props['renderPanel'];
  onLines: Props['onLines'];
  onParagraph: Props['onParagraph'];
  paragraphUuid: string | null;
  thinkingSigns: ReadonlyMap<string, string[]>;
  holdSize: boolean;
  unsure: ReadonlySet<string>;
  pick: ReadonlySet<string> | null;
  foot: React.ReactNode;
}): React.JSX.Element {
  const frame = useMemo(() => flowFrame(room), [room]);
  const rows = useMemo(() => decideRows(data.toDecide), [data.toDecide]);
  const bodySize = useMemo(() => bodySizeOf(paragraphs), [paragraphs]);
  const withFoot = !!foot;
  const available = room.height - FRAME.textTop;
  // The step the page starts at: the largest whose estimated height fits (one layout for most pages).
  const estimated = useMemo(
    () =>
      firstStep(
        scale =>
          estimateFlowHeight(
            [
              ...paragraphs.map((paragraph, index) => ({
                text: viewText(paragraph),
                fontSize: flowFontSize(paragraph.fontSize, bodySize, scale),
                gapBefore: index === 0 ? 0 : FLOW.body * scale * (paragraph.heading ? FLOW.headingGap : FLOW.gap),
              })),
              ...rows.map(row => ({text: `${row.head}\n${row.segments.map(segment => segment.text).join('')}`, fontSize: FLOW.body * scale, gapBefore: 16})),
            ],
            frame.textWidth,
          ) + (withFoot ? FOOT_LINE : 0),
        available,
      ),
    [available, bodySize, frame.textWidth, paragraphs, rows, withFoot],
  );
  const [step, setStep] = useState(estimated);
  const scale = FLOW.steps[step];
  // What the page shows: a new text finds its size again (not while `holdSize`).
  const flowKey = useMemo(
    () => [...paragraphs.map(viewText), ...rows.map(row => `${row.head}|${row.segments.map(segment => segment.text).join('')}`)].join('\n'),
    [paragraphs, rows],
  );
  const lastKey = useRef(flowKey);
  // After a step change the layout measured before is not this size's: wait for the new one.
  const waitForMeasure = useRef(false);
  useEffect(() => {
    if (flowKey !== lastKey.current && !holdSize) {
      lastKey.current = flowKey;
      if (estimated !== step) {
        waitForMeasure.current = true;
        setStep(estimated);
      }
    }
  }, [estimated, flowKey, holdSize, step]);

  // What the text layout last reported per paragraph and the list's rows. It reports only when a
  // block's size or place changes, so a reading stays until a new one comes: a text that changes
  // in place (Adjust by a letter) is laid out at once with the places known.
  const [flowed, setFlowed] = useState<Map<string, Flowed> | null>(null);
  const [places, setPlaces] = useState<Map<string, {y: number; height: number}>>(new Map());
  const known = useRef(new Map<string, Partial<Flowed>>());
  const knownPlaces = useRef(new Map<string, {y: number; height: number}>());
  const complete = (items: Map<string, Partial<Flowed>>) =>
    paragraphs.every(paragraph => {
      const item = items.get(paragraph.id);
      return item?.y !== undefined && item.lines !== undefined;
    }) && rows.every(row => knownPlaces.current.has(row.key));
  const publish = () => {
    if (complete(known.current)) {
      setFlowed(new Map(known.current as Map<string, Flowed>));
      setPlaces(new Map(knownPlaces.current));
      requestEinkRefresh();
    }
  };
  const report = (id: string, part: Partial<Flowed>) => {
    waitForMeasure.current = false;
    known.current.set(id, {...known.current.get(id), ...part});
    publish();
  };
  const reportPlace = (key: string, y: number, height: number) => {
    waitForMeasure.current = false;
    knownPlaces.current.set(key, {y, height});
    publish();
  };
  // A new text: laid out again with what is known, if every block is known.
  useEffect(() => {
    if (complete(known.current)) {
      setFlowed(new Map(known.current as Map<string, Flowed>));
      setPlaces(new Map(knownPlaces.current));
    }
    // Only when the blocks change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paragraphs, rows]);

  const layout = useMemo(() => {
    if (!flowed) {
      return null;
    }
    const end = startTiming('pageView.layout', {paragraphs: paragraphs.length});
    const result = layoutOf(paragraphs, data, rows, flowed, places, frame, withFoot);
    end();
    return result;
  }, [data, flowed, frame, paragraphs, places, rows, withFoot]);
  useEffect(() => {
    if (!layout) {
      return;
    }
    onLines?.(layout.frameLines.map(line => line.opIds).filter(opIds => opIds.length > 0));
    if (waitForMeasure.current || holdSize) {
      return;
    }
    const next = fitStep(layout.height, available, step);
    if (next !== step) {
      waitForMeasure.current = true;
      setStep(next);
    }
  }, [available, holdSize, layout, onLines, step]);

  // The parts: the one shown follows the open item.
  const parts = useMemo(() => partsOf(layout, room), [layout, room]);
  const [shown, setShown] = useState(0);
  const part = Math.min(shown, parts.length - 1);
  const currentAt = layout ? placeOf(layout, current) : null;
  useEffect(() => {
    if (currentAt !== null && parts.length > 1) {
      setShown(partOf(parts, currentAt));
    }
  }, [currentAt, parts]);
  const turn = (to: number) => {
    setShown(to);
    requestEinkRefresh();
  };
  const visible = parts[part];
  const viewTop = FRAME.textTop + (part > 0 ? PART_LINE : 0);
  const viewHeight = parts.length > 1 ? visible.bottom - visible.top : room.height - FRAME.textTop;
  const inPart = (y: number) => parts.length === 1 || (y >= visible.top && y <= visible.bottom);
  const below = parts.slice(part + 1);
  const belowCount = (kinds: Array<ColumnSign['kind']>) =>
    (layout?.signs ?? [])
      .filter(sign => kinds.includes(sign.kind) && below.some(item => sign.y >= item.top && sign.y <= item.bottom))
      .reduce((sum, sign) => sum + (sign.kind === 'more' ? sign.opIds?.length ?? 0 : 1), 0);

  const visibleSigns = (layout?.signs ?? []).filter(sign => inPart(sign.y));
  const targets: PlacedSign[] = visibleSigns.map(sign => ({
    kind: sign.kind === 'more' ? 'change' : sign.kind,
    key: sign.key,
    x: sign.x,
    y: sign.y,
  }));
  // Taps land on the layer that holds the whole column, so their place is the column's.
  const onPress = (event: GestureResponderEvent) => {
    if (!layout) {
      return;
    }
    const point = {x: event.nativeEvent.locationX, y: event.nativeEvent.locationY};
    const hit = hitTest([], targets, point, TOLERANCE);
    if (pick) {
      // Picking: only a candidate's sign or a line with a candidate answers.
      const picked = hit && hit.kind !== 'note' && pick.has(hit.kind === 'change' ? hit.opId : hit.key) ? hit : null;
      const opId = picked ? null : lineHit(layout.frameLines, point.y, pick);
      if (picked || opId) {
        onOpen(picked ?? {kind: 'change', opId: opId as string});
      }
      return;
    }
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
  const pickable = (sign: ColumnSign): boolean =>
    !!pick && (pick.has(sign.key) || !!sign.opIds?.some(opId => pick.has(opId)));
  // Frames around the lines and To decide rows that can be picked (over the text, never in it).
  const pickFrames = pick
    ? [
        ...(layout?.frameLines ?? []).filter(line => line.opIds.some(opId => pick.has(opId))).map(line => ({key: `l:${line.top}`, top: line.top, bottom: line.bottom})),
        ...(layout?.decide ?? []).filter(row => pick.has(row.key)).map(row => ({key: `d:${row.key}`, top: row.top, bottom: row.bottom})),
      ].filter(item => inPart(item.top))
    : [];
  const marked = paragraphUuid ? paragraphs.find(item => item.uuid === paragraphUuid) : undefined;
  const markedAt = marked ? layout?.origins.get(marked.id) : undefined;
  return (
    <View style={StyleSheet.absoluteFill}>
      {part > 0 ? (
        <View style={[styles.abs, styles.partLine, {left: FRAME.textLeft, top: FRAME.textTop}]}>
          <TextLink label="▴ Above" accessibilityLabel="Show the part of the page above" onPress={() => turn(part - 1)} />
        </View>
      ) : null}
      <View style={[styles.abs, styles.window, {top: viewTop, height: viewHeight}]}>
        <Pressable
          onPress={onPress}
          style={[styles.abs, styles.layer, {top: -visible.top, height: FRAME.textTop + (layout?.height ?? 0) + room.height}]}
          accessibilityLabel="The page as it will read">
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {markedAt ? (
              <View style={[styles.abs, styles.paragraphBar, {left: FRAME.textLeft - 16, top: markedAt.y, height: Math.max(markedAt.height, FRAME.sign)}]} />
            ) : null}
            <ThinkingSigns
              rows={paragraphs.flatMap(paragraph => {
                const labels = paragraph.uuid ? thinkingSigns.get(paragraph.uuid) : undefined;
                const origin = layout?.origins.get(paragraph.id);
                return labels && origin && inPart(origin.y) ? [{key: paragraph.id, top: origin.y, labels}] : [];
              })}
            />
            <View style={[styles.abs, {left: FRAME.textLeft, top: FRAME.textTop, width: frame.textWidth}]}>
              {paragraphs.length === 0 ? <Text style={styles.hint}>No text on this page.</Text> : null}
              {paragraphs.map((paragraph, index) => (
                <Paragraph
                  key={paragraph.id}
                  paragraph={paragraph}
                  fontSize={flowFontSize(paragraph.fontSize, bodySize, scale)}
                  gapBefore={index === 0 ? 0 : FLOW.body * scale * (paragraph.heading ? FLOW.headingGap : FLOW.gap)}
                  onPlace={(y, height) => report(paragraph.id, {y, height})}
                  onLines={lines => report(paragraph.id, {lines})}
                  unsure={unsure}
                />
              ))}
              {withFoot ? <View style={styles.foot} /> : null}
              <DecideList rows={rows} fontSize={FLOW.body * scale} onPlace={reportPlace} headingKey={HEADING_KEY} />
            </View>
            {pickFrames.map(item => (
              <View
                key={item.key}
                style={[styles.abs, styles.pickFrame, {left: FRAME.textLeft - 6, top: item.top - 2, width: frame.columnX - FRAME.textLeft + 2, height: item.bottom - item.top + 4}]}
              />
            ))}
            {visibleSigns.filter(pickable).map(sign => (
              <View
                key={`ring:${sign.kind}:${sign.key}`}
                style={[styles.abs, styles.pickRing, {left: sign.x - RING / 2, top: sign.y - RING / 2, width: RING, height: RING}]}
              />
            ))}
            {visibleSigns.map(sign => (
              <View key={`${sign.kind}:${sign.key}`} style={[styles.abs, {left: sign.x - FRAME.sign / 2, top: sign.y - FRAME.sign / 2}]}>
                {sign.kind === 'change' ? (
                  <MarkSign sign={data.signs[sign.key] ?? {type: 'number', label: '?'}} size={FRAME.sign} filled={filled(sign)} dashed={unsure.has(sign.key)} />
                ) : sign.kind === 'more' ? (
                  <MarkSign sign={{type: 'number', label: `+${sign.opIds?.length ?? 0}`}} size={FRAME.sign} filled={filled(sign)} />
                ) : sign.kind === 'decide' ? (
                  <MarkSign sign={{type: 'number', label: rows.find(row => row.key === sign.key)?.sign ?? '?'}} size={FRAME.sign} filled={filled(sign)} />
                ) : (
                  <View style={[styles.noteSign, filled(sign) ? styles.signCurrent : null]}>
                    <NoteSign kind={sign.kind} />
                  </View>
                )}
              </View>
            ))}
          </View>
          {layout && layout.footTop !== null && inPart(layout.footTop) ? (
            <View style={[styles.abs, styles.foot, {left: FRAME.textLeft, top: layout.footTop}]}>{foot}</View>
          ) : null}
          {(layout?.decide ?? []).filter(row => inPart(row.top)).map(row => {
            const item = rows.find(entry => entry.key === row.key);
            return (
              <Pressable
                key={row.key}
                accessibilityRole="button"
                accessibilityLabel={`To decide: ${item?.head ?? ''}`}
                onPress={() => (!pick || pick.has(row.key)) && onOpen({kind: 'decide', key: row.key})}
                style={[styles.abs, {left: FRAME.textLeft, top: row.top, width: frame.columnX + FRAME.sign - FRAME.textLeft, height: row.bottom - row.top}]}
              />
            );
          })}
        </Pressable>
      </View>
      {below.length > 0 ? (
        <View style={[styles.abs, styles.partLine, {left: FRAME.textLeft, top: viewTop + viewHeight}]}>
          <TextLink
            label={['▾ Below', plural(belowCount(['change', 'more']), 'edit'), plural(belowCount(['decide']), 'to decide', 'to decide')].filter(Boolean).join(' · ')}
            accessibilityLabel="Show the part of the page below"
            onPress={() => turn(part + 1)}
          />
        </View>
      ) : null}
      {renderPanel && layout ? renderPanel(layout.frame) : null}
    </View>
  );
}

/** "2 edits", "" for none. */
function plural(count: number, one: string, many = `${one}s`): string {
  return count === 0 ? '' : `${count} ${count === 1 ? one : many}`;
}

function Paragraph({
  paragraph,
  fontSize,
  gapBefore,
  onPlace,
  onLines,
  unsure,
}: {
  paragraph: ViewParagraph;
  fontSize: number;
  gapBefore: number;
  onPlace: (y: number, height: number) => void;
  onLines: (lines: Array<{text: string; y: number; height: number}>) => void;
  unsure: ReadonlySet<string>;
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
      {renderView(underlineSegments(paragraph.segments, underlines), unsure)}
    </Text>
  );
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
  window: {
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  layer: {
    left: 0,
    right: 0,
  },
  partLine: {
    height: PART_LINE,
    justifyContent: 'center',
  },
  foot: {
    height: FOOT_LINE,
    justifyContent: 'center',
  },
  noteSign: {
    transform: [{scale: 0.75}],
  },
  pickFrame: {
    borderWidth: 2,
    borderColor: COLORS.text,
    borderRadius: 4,
  },
  pickRing: {
    borderWidth: 3,
    borderColor: COLORS.text,
    borderRadius: RING / 2,
  },
  signCurrent: {
    borderWidth: 1.5,
    borderColor: COLORS.text,
    borderRadius: 16,
  },
});
