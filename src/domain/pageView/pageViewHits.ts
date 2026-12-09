/**
 * What a tap on the page view opens (technical-design-page-review.md §3, §4.2): a margin sign, or
 * the change nearest the tap on the line under it (then the lines just above and below), when the
 * tap is on it or within the tolerance around it; plain text opens nothing. The UI
 * draws each line in its own font, so a line's drawn width differs a little from the measured
 * one; a tap's x is mapped onto the measured line in proportion. Pure; all numbers in one unit
 * (the caller's: page pixels or dp).
 */
import type {ViewLine} from './pageViewLines';

export type Hit = {kind: 'change'; opId: string} | {kind: 'decide'; key: string} | {kind: 'note'; key: string};

/** A line as placed on the drawn page: its measured line, its page top, and where it was drawn. */
export type PlacedLine = {
  line: ViewLine;
  /** The paragraph's left and top on the page (measured coordinates are relative to them). */
  originX: number;
  originY: number;
  /** The drawn line's left and width, in the same unit; missing until it reported its layout. */
  drawn?: {left: number; width: number};
};

/** A margin target: a change's marker (key = its op id), a To decide "?" or a note sign. */
export type PlacedSign = {kind: 'change' | 'decide' | 'comment' | 'image'; key: string; x: number; y: number};

export type HitTolerance = {
  /** Half the side of a margin sign's tap square. */
  sign: number;
  /** How far above or below a line a tap still counts for it. */
  line: number;
  /** How wide a gap mark counts on each side. */
  gap: number;
};

/** The tap's x on the measured line (relative to the paragraph's origin). */
export function measuredX(placed: PlacedLine, x: number): number {
  const {line, drawn, originX} = placed;
  const measuredWidth = line.right - line.left;
  if (!drawn || drawn.width <= 0 || measuredWidth <= 0) {
    return x - originX;
  }
  return line.left + ((x - drawn.left) * measuredWidth) / drawn.width;
}

/** The drawn x of a measured x on the line (the frame around the current change uses it). */
export function drawnX(placed: PlacedLine, x: number): number {
  const {line, drawn, originX} = placed;
  const measuredWidth = line.right - line.left;
  if (!drawn || drawn.width <= 0 || measuredWidth <= 0) {
    return originX + x;
  }
  return drawn.left + ((x - line.left) * drawn.width) / measuredWidth;
}

function nearestOnLine(placed: PlacedLine, x: number, gapWidth: number, reach: number): string | null {
  const at = measuredX(placed, x);
  let best: {opId: string; distance: number} | null = null;
  const consider = (opId: string, left: number, right: number) => {
    const distance = at < left ? left - at : at > right ? at - right : 0;
    if (!best || distance < best.distance) {
      best = {opId, distance};
    }
  };
  placed.line.spans.forEach(span => consider(span.opId, span.left, span.right));
  placed.line.gaps.forEach(gap => consider(gap.opId, gap.x - gapWidth, gap.x + gapWidth));
  const found = best as {opId: string; distance: number} | null;
  return found && found.distance <= reach ? found.opId : null;
}

export function hitTest(
  lines: PlacedLine[],
  signs: PlacedSign[],
  point: {x: number; y: number},
  tolerance: HitTolerance,
): Hit | null {
  // The nearest sign within reach: markers of one line sit close together.
  const sign = signs
    .filter(item => Math.abs(item.x - point.x) <= tolerance.sign && Math.abs(item.y - point.y) <= tolerance.sign)
    .sort((a, b) => Math.hypot(a.x - point.x, a.y - point.y) - Math.hypot(b.x - point.x, b.y - point.y))[0];
  if (sign) {
    return sign.kind === 'change'
      ? {kind: 'change', opId: sign.key}
      : sign.kind === 'decide'
      ? {kind: 'decide', key: sign.key}
      : {kind: 'note', key: sign.key};
  }
  const hasChanges = (placed: PlacedLine) => placed.line.spans.length > 0 || placed.line.gaps.length > 0;
  const top = (placed: PlacedLine) => placed.originY + placed.line.top;
  const bottom = (placed: PlacedLine) => placed.originY + placed.line.bottom;
  const under = lines.filter(placed => point.y >= top(placed) && point.y <= bottom(placed));
  const near = lines
    .filter(placed => !under.includes(placed))
    .filter(placed => point.y >= top(placed) - tolerance.line && point.y <= bottom(placed) + tolerance.line)
    .sort((a, b) => Math.min(Math.abs(point.y - top(a)), Math.abs(point.y - bottom(a))) - Math.min(Math.abs(point.y - top(b)), Math.abs(point.y - bottom(b))));
  for (const placed of [...under, ...near]) {
    // Only a tap within the line's width (with the tolerance) counts.
    const at = measuredX(placed, point.x);
    if (at < placed.line.left - tolerance.gap || at > placed.line.right + tolerance.gap || !hasChanges(placed)) {
      continue;
    }
    const opId = nearestOnLine(placed, point.x, tolerance.gap, tolerance.line);
    if (opId) {
      return {kind: 'change', opId};
    }
  }
  return null;
}
