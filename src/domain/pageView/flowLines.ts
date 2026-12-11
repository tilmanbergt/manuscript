/**
 * The page view as a column of text (technical-design-page-workspace.md §14, Tilman's device
 * test): every paragraph starts at the same left edge, has the same width and the same gap to the
 * next; the view wraps the lines itself, so the text never runs under the sign column or the
 * panel. Only the reading order and the explicit line breaks come from the note, not the
 * textboxes' places. Sizes follow the paragraph's size relative to the page's body text, so
 * headings stay larger. This file: the frame, the font sizes, and which changes each drawn line
 * holds, from the lines the text layout reports. Pure; sizes in dp.
 */
import {estimateLines} from '../textPages';
import type {GapMark, ViewSegment} from './pageViewModel';

export const FLOW = {
  /** The body text's size at full scale, in dp. */
  body: 20,
  /** A paragraph's size relative to the body is kept between these. */
  minRatio: 0.8,
  maxRatio: 1.8,
  /**
   * The sizes a full page steps down through, largest first (technical-design-page-parts-to-decide.md
   * §3.2). The last is the readable minimum: what doesn't fit there goes to a further part.
   */
  steps: [1, 0.9, 0.8],
  /** Gap after a paragraph and before a heading, in body sizes. */
  gap: 0.6,
  headingGap: 1.2,
} as const;

/**
 * The step to start a page at: the largest whose estimated height fits `available`; the last
 * step when none does. `estimate(scale)` is the flow's height at that scale.
 */
export function firstStep(estimate: (scale: number) => number, available: number): number {
  const index = FLOW.steps.findIndex(scale => estimate(scale) <= available);
  return index >= 0 ? index : FLOW.steps.length - 1;
}

/** A line's height as a share of its font size, for the estimate (React Native's default leading). */
export const LINE_SHARE = 1.2;

/** The estimated height of a column of text blocks wrapped at `width` (`textPages.estimateLines`). */
export function estimateFlowHeight(blocks: Array<{text: string; fontSize: number; gapBefore: number}>, width: number): number {
  return blocks.reduce((sum, block) => sum + block.gapBefore + estimateLines(block.text, width, block.fontSize) * block.fontSize * LINE_SHARE, 0);
}

/** After measuring at step `step`: one step down when the flow is too high, else the same step. */
export function fitStep(measured: number, available: number, step: number): number {
  return measured > available && step < FLOW.steps.length - 1 ? step + 1 : step;
}

/** The page's body size in page units: the size most of its text has. */
export function bodySizeOf(paragraphs: Array<{fontSize: number; heading: boolean; segments: ViewSegment[]}>): number {
  const weight = new Map<number, number>();
  paragraphs
    .filter(paragraph => !paragraph.heading)
    .forEach(paragraph => {
      const length = paragraph.segments.reduce((sum, segment) => sum + segment.text.length, 0);
      weight.set(paragraph.fontSize, (weight.get(paragraph.fontSize) ?? 0) + length);
    });
  const best = [...weight].sort((a, b) => b[1] - a[1])[0];
  return best?.[0] ?? paragraphs[0]?.fontSize ?? 1;
}

/** A paragraph's drawn size: the body size times its ratio to the page's body, kept in bounds. */
export function flowFontSize(fontSize: number, bodySize: number, scale = 1): number {
  const ratio = Math.min(FLOW.maxRatio, Math.max(FLOW.minRatio, fontSize / Math.max(1, bodySize)));
  return Math.round(FLOW.body * ratio * scale * 10) / 10;
}

export type FlowRange = {start: number; end: number};

/**
 * The text ranges of the drawn lines, from the texts the layout reports for them: each found in
 * the text from where the line before ended (a layout may leave out the line break or spaces at a
 * line's end); the last line ends at the text's end.
 */
export function flowRanges(lineTexts: string[], text: string): FlowRange[] {
  let offset = 0;
  const starts = lineTexts.map(line => {
    const core = line.replace(/\s+$/, '');
    const found = core.length > 0 ? text.indexOf(core, offset) : -1;
    const start = found >= 0 ? found : Math.min(offset, text.length);
    offset = start + (found >= 0 ? core.length : line.length);
    return start;
  });
  return starts.map((start, index) => ({
    start,
    end: index === starts.length - 1 ? text.length : Math.max(start, starts[index + 1]),
  }));
}

/**
 * The changes a line holds, in text order, each once: new or moved text that has visible
 * characters on it, and the places of removed text (a place at the line's very end belongs to it
 * only when it is the last line).
 */
export function rangeChanges(
  paragraph: {segments: ViewSegment[]; gaps: GapMark[]},
  range: FlowRange,
  last: boolean,
): string[] {
  const places: Array<{opId: string; at: number}> = [];
  let offset = 0;
  paragraph.segments.forEach(segment => {
    const from = offset;
    offset += segment.text.length;
    if (!segment.op) {
      return;
    }
    const start = Math.max(from, range.start);
    const end = Math.min(offset, range.end);
    if (end > start && segment.text.slice(start - from, end - from).trim().length > 0) {
      places.push({opId: segment.op, at: start});
    }
  });
  paragraph.gaps.forEach(gap => {
    if (gap.index >= range.start && (gap.index < range.end || (last && gap.index <= range.end))) {
      places.push({opId: gap.opId, at: gap.index});
    }
  });
  const seen = new Set<string>();
  return places
    .sort((a, b) => a.at - b.at)
    .filter(place => !seen.has(place.opId) && seen.add(place.opId))
    .map(place => place.opId);
}
