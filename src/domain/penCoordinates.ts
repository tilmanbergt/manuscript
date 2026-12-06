/**
 * What a pen-up carries, and how its strokes are recognised again: the payload's elements, the pen
 * (EMR) coordinates turned into page pixels, and "the same stroke" by its place (supernote-host-
 * facts.md: a uuid names one read, not a stroke). Pure.
 */
import type {Rect} from './textboxModel';

/** A point as the SDK's accessors give it. */
export type XY = {x: number; y: number};

/** How far apart two rects of the same stroke may be (page pixels per edge). */
export const SAME_STROKE_PX = 3;

/** A pen-up payload's elements (an array, or one object). */
export function payloadItems(payload: unknown): Array<Record<string, unknown>> {
  const items = Array.isArray(payload) ? payload : payload && typeof payload === 'object' ? [payload] : [];
  return items.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item));
}

/**
 * Pen (EMR) coordinates of a pen-up's points to page pixels: x runs along the page's height,
 * y back across its width (device finding, supernote-host-facts.md).
 */
export function emrToPage(points: XY[], maxX: number, maxY: number, size: {width: number; height: number}): XY[] {
  return points.map(point => ({x: ((maxY - point.y) * size.width) / maxY, y: (point.x * size.height) / maxX}));
}

/** Whether points can't be page pixels: some lie outside the page. */
export function looksLikePenCoordinates(points: XY[], size: {width: number; height: number}): boolean {
  return points.some(point => point.x > size.width + 1 || point.y > size.height + 1);
}

/** Two rects of the same stroke: every edge within `SAME_STROKE_PX`. */
export function sameStroke(a: Rect, b: Rect): boolean {
  return (
    Math.abs(a.left - b.left) <= SAME_STROKE_PX &&
    Math.abs(a.top - b.top) <= SAME_STROKE_PX &&
    Math.abs(a.right - b.right) <= SAME_STROKE_PX &&
    Math.abs(a.bottom - b.bottom) <= SAME_STROKE_PX
  );
}
