/**
 * A page-view paragraph cut into the lines NOTE's own text layout gives it (the native detailed
 * measurement, technical-design-page-review.md §3, §4.2): each line's segments, and where on the
 * line each change is - the span of its new text, or the x of the place its removed text was.
 * Positions are in the measurement's coordinates (page pixels from the textbox's left). Pure.
 */
import type {NativeDetailedLine, NativeDetailedWord} from '../textboxLayout';
import type {GapMark, ViewSegment} from './pageViewModel';

export type LineMeasurement = {
  lines: Array<Pick<NativeDetailedLine, 'start' | 'end' | 'top' | 'bottom' | 'left' | 'right'>>;
  words: Array<Pick<NativeDetailedWord, 'start' | 'end' | 'lineIndex' | 'left' | 'right' | 'charEdges'>>;
};

export type OpSpan = {opId: string; left: number; right: number};
export type GapPlace = {opId: string; x: number};

export type ViewLine = {
  index: number;
  start: number;
  end: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  segments: ViewSegment[];
  spans: OpSpan[];
  gaps: GapPlace[];
};

/** The segments cut to [start, end), keeping style and op. */
export function sliceViewSegments(segments: ViewSegment[], start: number, end: number): ViewSegment[] {
  const result: ViewSegment[] = [];
  let offset = 0;
  for (const segment of segments) {
    const from = Math.max(start, offset);
    const to = Math.min(end, offset + segment.text.length);
    if (to > from) {
      result.push({...segment, text: segment.text.slice(from - offset, to - offset)});
    }
    offset += segment.text.length;
  }
  return result;
}

/**
 * The x of character `index` on its line: from the word's letter edges when the measurement has
 * them, else shared out evenly over the word; between words, the edge of the word before (or the
 * line's left).
 */
export function charX(measurement: LineMeasurement, lineIndex: number, index: number): number {
  const line = measurement.lines[lineIndex];
  const words = measurement.words.filter(word => word.lineIndex === lineIndex);
  const inside = words.find(word => index >= word.start && index <= word.end);
  if (inside) {
    const edges = inside.charEdges;
    const offset = index - inside.start;
    if (edges && edges.length === inside.end - inside.start + 1 && edges[offset] !== undefined) {
      return edges[offset];
    }
    const share = inside.end > inside.start ? offset / (inside.end - inside.start) : 0;
    return inside.left + share * (inside.right - inside.left);
  }
  const before = words.filter(word => word.end <= index).pop();
  if (before) {
    return before.right;
  }
  const after = words.find(word => word.start >= index);
  return after ? after.left : line?.left ?? 0;
}

function lineOf(lines: LineMeasurement['lines'], index: number): number {
  const found = lines.findIndex(line => index >= line.start && index < line.end);
  if (found >= 0) {
    return found;
  }
  // The text's end, or a place at a line's very end: the last line that starts at or before it.
  for (let line = lines.length - 1; line >= 0; line -= 1) {
    if (lines[line].start <= index) {
      return line;
    }
  }
  return 0;
}

/** The paragraph's lines with their segments, change spans and gap places. */
export function toLines(paragraph: {segments: ViewSegment[]; gaps: GapMark[]}, measurement: LineMeasurement): ViewLine[] {
  const lines: ViewLine[] = measurement.lines.map((line, index) => ({
    index,
    start: line.start,
    end: line.end,
    top: line.top,
    bottom: line.bottom,
    left: line.left,
    right: line.right,
    segments: sliceViewSegments(paragraph.segments, line.start, line.end),
    spans: [],
    gaps: [],
  }));
  if (lines.length === 0) {
    return lines;
  }
  // Each op's text, cut by line.
  let offset = 0;
  paragraph.segments.forEach(segment => {
    const from = offset;
    const to = offset + segment.text.length;
    offset = to;
    if (!segment.op) {
      return;
    }
    lines.forEach(line => {
      const start = Math.max(from, line.start);
      const end = Math.min(to, line.end);
      // Trailing spaces at the line's end take no room.
      const text = segment.text.slice(start - from, end - from).replace(/\s+$/, '');
      if (end <= start || text.length === 0) {
        return;
      }
      const left = charX(measurement, line.index, start);
      const right = charX(measurement, line.index, start + text.length);
      const last = line.spans[line.spans.length - 1];
      if (last && last.opId === segment.op && Math.abs(last.right - left) < 1) {
        last.right = right;
      } else {
        line.spans.push({opId: segment.op as string, left, right: Math.max(left, right)});
      }
    });
  });
  paragraph.gaps.forEach(gap => {
    const lineIndex = lineOf(measurement.lines, gap.index);
    lines[lineIndex].gaps.push({opId: gap.opId, x: charX(measurement, lineIndex, gap.index)});
  });
  return lines;
}

/** A line with every position multiplied by `scale` (page pixels to dp). */
export function scaleLine(line: ViewLine, scale: number): ViewLine {
  return {
    ...line,
    top: line.top * scale,
    bottom: line.bottom * scale,
    left: line.left * scale,
    right: line.right * scale,
    spans: line.spans.map(span => ({...span, left: span.left * scale, right: span.right * scale})),
    gaps: line.gaps.map(gap => ({...gap, x: gap.x * scale})),
  };
}

/** The changes on a line, left to right, each once: what its margin marker opens. */
export function lineChanges(line: ViewLine): string[] {
  const places = [
    ...line.spans.map(span => ({opId: span.opId, x: span.left})),
    ...line.gaps.map(gap => ({opId: gap.opId, x: gap.x})),
  ].sort((a, b) => a.x - b.x);
  const seen = new Set<string>();
  return places.filter(place => !seen.has(place.opId) && seen.add(place.opId)).map(place => place.opId);
}
