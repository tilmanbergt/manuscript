import {rectHeight, rectWidth, unionRects} from './geometry';
import {plural} from './plural';
import type {Rect} from './textboxModel';

/**
 * Small stray marks (a dot, a slip of the pen) don't keep text from being laid out again: they mean
 * nothing where they are. Strokes near each other are one group, so a short handwritten word, made of
 * many small strokes, is never taken for stray. A group is stray when it is small and away from every
 * textbox. Sizes in page pixels. Pure.
 */

/** Strokes this close belong together. */
const GROUP_GAP_PX = 40;
/** A stray group is at most this wide and high. */
const STRAY_SIZE_PX = 80;
/** Closer to a textbox than this, a small mark may belong to its text. */
const TEXT_GAP_PX = 40;

/** Whether two rects are less than `gap` apart in both directions. */
function near(a: Rect, b: Rect, gap: number): boolean {
  return a.left - b.right < gap && b.left - a.right < gap && a.top - b.bottom < gap && b.top - a.bottom < gap;
}

/** The strokes (their indexes) that are only small stray marks. */
export function strayStrokes(strokes: Rect[], textboxes: Rect[]): Set<number> {
  const stray = new Set<number>();
  const left = new Set(strokes.keys());
  for (const start of strokes.keys()) {
    if (!left.delete(start)) {
      continue;
    }
    const group = [start];
    for (const member of group) {
      for (const other of left) {
        if (near(strokes[member], strokes[other], GROUP_GAP_PX)) {
          left.delete(other);
          group.push(other);
        }
      }
    }
    const bounds = unionRects(group.map(index => strokes[index])) as Rect;
    const small = rectWidth(bounds) <= STRAY_SIZE_PX && rectHeight(bounds) <= STRAY_SIZE_PX;
    if (small && !textboxes.some(textbox => near(bounds, textbox, TEXT_GAP_PX))) {
      group.forEach(index => stray.add(index));
    }
  }
  return stray;
}

/** The line for stray marks left in place, or null for none: the check and the result say it alike. */
export function strayNote(count: number): string | null {
  return count > 0 ? `${plural(count, 'small mark')} ${count === 1 ? 'stays' : 'stay'} in place` : null;
}
