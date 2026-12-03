/**
 * Where a mark's number goes on the page when text is tagged to it
 * (technical-design-mark-number-circles.md §3.2): in the circle the user drew for it, inside a
 * strike's loop, or in a ring the plugin draws, placed so it touches neither the mark nor the text
 * around it:
 * - a slash: centre at the slash's top, just right of the slash there;
 * - a strike with a short line at each end (taking text without the user's circle): centre at the
 *   right line's top, just right of it;
 * - a caret: centred in its opening (a step: right of its upper end), where its number always was;
 * - a plain strike: ¾ of a ring above its middle height, right of its end (§9).
 * Pure.
 */
import {ringBeside} from '../penEditTags';
import type {Rect} from '../textboxModel';
import {rectsWithRole, type Reading} from './reading';
import {caretNumberCenter} from './shapes/caret';

export type MarkSign = {
  /** The ring the plugin draws, or null when the number goes into the user's circle or loop. */
  ring: Rect | null;
  /** The box the number is centred in. */
  numberIn: Rect;
};

/** The x of the line from `top` to `bottom` at height `y` (clamped to the line). */
function xAt(top: {x: number; y: number}, bottom: {x: number; y: number}, y: number): number {
  const span = bottom.y - top.y;
  if (span <= 0) {
    return top.x;
  }
  const t = Math.min(1, Math.max(0, (y - top.y) / span));
  return top.x + (bottom.x - top.x) * t;
}

export function markSign(reading: Reading, size: number, pageWidth: number): MarkSign {
  if (reading.numberPlace) {
    return {ring: null, numberIn: reading.numberPlace};
  }
  if (reading.kind === 'replaceLoop') {
    return {ring: null, numberIn: rectsWithRole(reading, 'modifier')[0]};
  }
  const half = size / 2;
  const ring = (rect: Rect): MarkSign => ({ring: rect, numberIn: rect});

  if (reading.shape.kind === 'slash') {
    const {top, bottom} = reading.shape.slash;
    // The slash's span over the ring's lower half: a slash leaning right is cleared at its top.
    const lower = xAt(top, bottom, top.y + half);
    return ring(ringBeside({centerY: top.y, left: Math.min(top.x, lower), right: Math.max(top.x, lower)}, size, pageWidth));
  }
  if (reading.shape.kind === 'caret') {
    const center = caretNumberCenter(reading.shape.caret);
    return ring({left: Math.round(center.x - half), top: Math.round(center.y - half), right: Math.round(center.x + half), bottom: Math.round(center.y + half)});
  }
  const strike = rectsWithRole(reading, 'mark')[0];
  const verticals = rectsWithRole(reading, 'modifier');
  if ((reading.kind === 'strikeVerticals' || reading.kind === 'replaceVerticals') && verticals.length > 0) {
    const right = verticals.reduce((best, rect) => (rect.right > best.right ? rect : best));
    return ring(ringBeside({centerY: right.top, left: right.left, right: right.right}, size, pageWidth));
  }
  const middle = (strike.top + strike.bottom) / 2;
  return ring(ringBeside({centerY: middle - size * 0.75, left: strike.left, right: strike.right}, size, pageWidth));
}
