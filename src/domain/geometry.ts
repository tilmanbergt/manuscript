import type {Point, Rect} from './textboxModel';

/**
 * Shared geometry helpers for Supernote textbox-aware plugins.
 *
 * These utilities deliberately stay close to the NOTE plugin data model:
 * page-space rectangles, textbox frame rectangles, and reading-order sorting.
 * They are intended to be copied or reused across sibling Supernote plugins.
 */

export type TextboxRectCarrier = {
  textBox: {
    textRect: Rect;
  };
};

export function cloneRect(rect: Rect): Rect {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
  };
}

export function rectWidth(rect: Rect): number {
  return Math.max(0, rect.right - rect.left);
}

export function rectHeight(rect: Rect): number {
  return Math.max(0, rect.bottom - rect.top);
}

export function rectCenter(rect: Rect): {x: number; y: number} {
  return {
    x: (rect.left + rect.right) / 2,
    y: (rect.top + rect.bottom) / 2,
  };
}

export function rectOverlapWidth(left: Rect, right: Rect): number {
  return Math.max(0, Math.min(left.right, right.right) - Math.max(left.left, right.left));
}

export function rectOverlapHeight(left: Rect, right: Rect): number {
  return Math.max(0, Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top));
}

export function horizontalOverlapRatio(left: Rect, right: Rect): number {
  const overlap = rectOverlapWidth(left, right);
  const minimumWidth = Math.max(1, Math.min(rectWidth(left), rectWidth(right)));
  return overlap / minimumWidth;
}

export function pointInRect(point: {x: number; y: number}, rect: Rect): boolean {
  return (
    point.x >= rect.left &&
    point.x <= rect.right &&
    point.y >= rect.top &&
    point.y <= rect.bottom
  );
}

export function rectsOverlap(left: Rect, right: Rect): boolean {
  return !(
    left.right <= right.left ||
    left.left >= right.right ||
    left.bottom <= right.top ||
    left.top >= right.bottom
  );
}

export function intersectionRect(left: Rect, right: Rect): Rect | null {
  const rect: Rect = {
    left: Math.max(left.left, right.left),
    top: Math.max(left.top, right.top),
    right: Math.min(left.right, right.right),
    bottom: Math.min(left.bottom, right.bottom),
  };

  if (rect.right <= rect.left || rect.bottom <= rect.top) {
    return null;
  }

  return rect;
}

/*
 * Bounds and unions are plain loops, not `Math.min(...list)`: the spread fails on very long point
 * lists. Each returns null when there is nothing to bound.
 */

/** Bounds of points; null for none. */
export function boundsOfPoints(points: Point[]): Rect | null {
  if (points.length === 0) {
    return null;
  }
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const point of points) {
    left = Math.min(left, point.x);
    right = Math.max(right, point.x);
    top = Math.min(top, point.y);
    bottom = Math.max(bottom, point.y);
  }
  return {left, top, right, bottom};
}

/** Bounds of a flat x, y list (as the SDK stores stroke points); null for fewer than one pair. */
export function boundsOfFlat(flat: number[]): Rect | null {
  return boundsOfFlatLists([flat]);
}

/** Bounds of several flat x, y lists together; null when none holds a pair. */
export function boundsOfFlatLists(lists: number[][]): Rect | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const flat of lists) {
    for (let index = 0; index + 1 < flat.length; index += 2) {
      left = Math.min(left, flat[index]);
      right = Math.max(right, flat[index]);
      top = Math.min(top, flat[index + 1]);
      bottom = Math.max(bottom, flat[index + 1]);
    }
  }
  return Number.isFinite(left) ? {left, top, right, bottom} : null;
}

/** The smallest rect holding all rects; null for none. */
export function unionRects(rects: Rect[]): Rect | null {
  if (rects.length === 0) {
    return null;
  }
  let {left, top, right, bottom} = rects[0];
  for (const rect of rects) {
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.right);
    bottom = Math.max(bottom, rect.bottom);
  }
  return {left, top, right, bottom};
}

/**
 * Sort textbox-like elements in visual reading order: top-to-bottom, then left-to-right.
 */
export function sortTextElementsByReadingOrder<T extends TextboxRectCarrier>(elements: T[]): T[] {
  return [...elements].sort((left, right) => {
    const topDiff = left.textBox.textRect.top - right.textBox.textRect.top;
    if (Math.abs(topDiff) > 1) {
      return topDiff;
    }

    const leftDiff = left.textBox.textRect.left - right.textBox.textRect.left;
    if (Math.abs(leftDiff) > 1) {
      return leftDiff;
    }

    return left.textBox.textRect.bottom - right.textBox.textRect.bottom;
  });
}

