/**
 * Drawing stored handwriting in a box (technical-design-pen-edits.md As built): the strokes'
 * points (page pixels, flat x,y lists) are fitted into the box keeping their aspect, thinned by
 * shape, and turned into straight segments the UI draws as thin rotated views. Pure, so it is
 * tested without a device.
 */

export type DrawBox = {width: number; height: number};

/** One straight piece of a stroke, placed for a view rotated about its centre. */
export type DrawSegment = {left: number; top: number; length: number; angle: number};

/**
 * A point is left out when the line without it stays this close (dp) to it: less than the drawn
 * line's width, so it can't be seen. Thinning by shape and not by the distance between points
 * keeps small letters readable however long the text is.
 */
const SHAPE_TOLERANCE = 0.5;
/** Points closer (dp) than this to the one before add nothing to see: skipped first, it is cheap. */
const MIN_POINT_GAP = 0.5;
/** Above this many segments the tolerance grows, so very long handwriting still draws quickly. */
export const MAX_SEGMENTS = 900;
const TOLERANCE_GROWTH = 1.5;

/** Room kept around the drawn strokes inside their box. */
export const STROKE_PADDING = 8;

type DrawPoint = {x: number; y: number};

/** The distance of `point` to the line from `a` to `b` (between its ends). */
function distanceToLine(point: DrawPoint, a: DrawPoint, b: DrawPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const squared = dx * dx + dy * dy;
  const along = squared > 0 ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / squared)) : 0;
  return Math.hypot(point.x - a.x - along * dx, point.y - a.y - along * dy);
}

/** The points needed to keep a stroke's shape within `tolerance` (Douglas-Peucker). */
function thinnedByShape(points: DrawPoint[], tolerance: number): DrawPoint[] {
  if (points.length < 3) {
    return points;
  }
  const keep = new Set([0, points.length - 1]);
  const spans: Array<[number, number]> = [[0, points.length - 1]];
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [from, to] = span;
    let farthest = -1;
    let distance = tolerance;
    for (let at = from + 1; at < to; at += 1) {
      const off = distanceToLine(points[at], points[from], points[to]);
      if (off > distance) {
        farthest = at;
        distance = off;
      }
    }
    if (farthest >= 0) {
      keep.add(farthest);
      spans.push([from, farthest], [farthest, to]);
    }
  }
  return points.filter((_, at) => keep.has(at));
}

const segmentCount = (strokes: DrawPoint[][]) => strokes.reduce((sum, points) => sum + Math.max(0, points.length - 1), 0);

export function strokeSegments(strokes: number[][], box: DrawBox, padding = STROKE_PADDING): DrawSegment[] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const points of strokes) {
    for (let i = 0; i + 1 < points.length; i += 2) {
      minX = Math.min(minX, points[i]);
      maxX = Math.max(maxX, points[i]);
      minY = Math.min(minY, points[i + 1]);
      maxY = Math.max(maxY, points[i + 1]);
    }
  }
  if (minX === Infinity) {
    return [];
  }
  const innerWidth = Math.max(1, box.width - 2 * padding);
  const innerHeight = Math.max(1, box.height - 2 * padding);
  const scale = Math.min(innerWidth / Math.max(1, maxX - minX), innerHeight / Math.max(1, maxY - minY));
  const offsetX = padding + (innerWidth - (maxX - minX) * scale) / 2;
  const offsetY = padding + (innerHeight - (maxY - minY) * scale) / 2;
  const placed = strokes.map(points => {
    const line: DrawPoint[] = [];
    for (let i = 0; i + 1 < points.length; i += 2) {
      const point = {x: offsetX + (points[i] - minX) * scale, y: offsetY + (points[i + 1] - minY) * scale};
      const before = line[line.length - 1];
      const isLast = i + 3 >= points.length;
      if (!before || isLast || Math.hypot(point.x - before.x, point.y - before.y) >= MIN_POINT_GAP) {
        line.push(point);
      }
    }
    return line;
  });

  let tolerance = SHAPE_TOLERANCE;
  let thinned = placed.map(points => thinnedByShape(points, tolerance));
  // A stroke can't get fewer than one line: with only such strokes left there is nothing to thin.
  while (segmentCount(thinned) > MAX_SEGMENTS && thinned.some(points => points.length > 2)) {
    tolerance *= TOLERANCE_GROWTH;
    thinned = thinned.map(points => thinnedByShape(points, tolerance));
  }
  return thinned.flatMap(points => points.slice(1).map((to, at) => segmentBetween(points[at], to)));
}

function segmentBetween(from: DrawPoint, to: DrawPoint): DrawSegment {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return {
    left: (from.x + to.x) / 2 - length / 2,
    top: (from.y + to.y) / 2,
    length: Math.max(1, length),
    angle: Math.atan2(to.y - from.y, to.x - from.x),
  };
}
