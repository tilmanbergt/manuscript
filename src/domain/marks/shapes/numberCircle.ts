/**
 * The user's own circle for a mark's number (technical-design-mark-number-circles.md §3.3): a
 * round stroke written right after the mark and near it, wherever it is — above, beside or below.
 * The writing order says it belongs to the mark, so its place can be free; a stroke written later
 * (another mark, a letter) is never taken. Pure.
 */
import {rectHeight, rectWidth} from '../../geometry';
import type {Rect} from '../../textboxModel';
import {unionRect, type MarkStroke} from '../markStroke';
import {REPLACE_LOOP_MAX_SIZE, REPLACE_LOOP_MIN_SIZE} from './strike';

/** A circle may be this far from the mark, or its own size if that is more. */
export const NUMBER_CIRCLE_REACH_PX = 24;

/** Its ends may lie this far apart, as a share of its size, for a stroke to be a closed circle. */
const CLOSED_SHARE = 0.5;

/** A rect that can hold a number circle: a loop's size, roundish. */
export function isNumberCircleRect(rect: Rect): boolean {
  const width = rectWidth(rect);
  const height = rectHeight(rect);
  const size = Math.max(width, height);
  return size >= REPLACE_LOOP_MIN_SIZE && size <= REPLACE_LOOP_MAX_SIZE && Math.min(width, height) >= size * 0.45;
}

/**
 * A stroke that can be a number circle: no straight line, a number circle's rect, and — when its
 * points were read — closed (its ends near each other), so a letter written there isn't taken.
 */
export function isNumberCircleShape(stroke: MarkStroke): boolean {
  if (stroke.straightLine || !isNumberCircleRect(stroke.rect)) {
    return false;
  }
  const points = stroke.points;
  if (!points || points.length < 2) {
    return true;
  }
  const first = points[0];
  const last = points[points.length - 1];
  const size = Math.max(rectWidth(stroke.rect), rectHeight(stroke.rect));
  return Math.hypot(last.x - first.x, last.y - first.y) <= size * CLOSED_SHARE;
}

/** The gap between two rects (0 when they touch or overlap). */
function gapBetween(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.left - b.right, b.left - a.right);
  const dy = Math.max(0, a.top - b.bottom, b.top - a.bottom);
  return Math.max(dx, dy);
}

/**
 * The mark's number circle among the candidates: the next stroke written after the mark's newest
 * one, when it is circle-shaped and within reach of the mark. Null otherwise.
 */
export function numberCircleAfter(mark: MarkStroke[], candidates: MarkStroke[]): MarkStroke | null {
  if (mark.length === 0) {
    return null;
  }
  const newest = Math.max(...mark.map(stroke => stroke.numInPage));
  const next = candidates
    .filter(stroke => stroke.numInPage > newest && !mark.includes(stroke))
    .reduce<MarkStroke | null>((best, stroke) => (!best || stroke.numInPage < best.numInPage ? stroke : best), null);
  if (!next || !isNumberCircleShape(next)) {
    return null;
  }
  const markRect = mark.map(stroke => stroke.rect).reduce((all, rect) => unionRect(all, rect));
  const size = Math.max(rectWidth(next.rect), rectHeight(next.rect));
  return gapBetween(markRect, next.rect) <= Math.max(NUMBER_CIRCLE_REACH_PX, size) ? next : null;
}
