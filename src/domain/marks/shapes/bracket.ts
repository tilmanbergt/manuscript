import {boundsOfPoints} from '../../geometry';
import type {Rect} from '../../textboxModel';
import type {MarkStroke, Point} from '../markStroke';
import {isNumberCircleShape} from './numberCircle';

/**
 * Brackets around handwriting (technical-design-bracket-text.md §3): `[` and `]`, each drawn in
 * one stroke, written one right after the other, mark the text between them; a `+` or a small
 * circle drawn right after them, left of `[`, says what the text is. Read from the strokes'
 * points alone, without any textbox. Pure.
 */

/** A bracket is at least this high (small handwriting, full pages). */
export const BRACKET_MIN_HEIGHT = 40;
/** A hook is this long at least and at most, whatever the bracket's height. */
export const BRACKET_HOOK_MIN = 15;
export const BRACKET_HOOK_MAX = 150;
/** A hook may rise or fall this steeply from its corner. */
const HOOK_MAX_SLOPE = Math.tan((30 * Math.PI) / 180);
/** Slack for a hook's slope, in pixels (a short wobble at the pen's end). */
const HOOK_SLOPE_SLACK = 10;
/** Halfway along a hook, it is at most this far (share of the hook, or pixels) from its end's height. */
const HOOK_BEND_SHARE = 0.35;
const HOOK_BEND_MIN = 8;
/** The upright's middle half stays within this much of one x: max(20, 15 % of the height). */
const UPRIGHT_SPREAD_SHARE = 0.15;
const UPRIGHT_SPREAD_MIN = 20;
/** An end counts as at the top (bottom) when within this share of the height of it. */
const END_BAND_SHARE = 0.3;
/** The two brackets: heights within 35 % of each other, tops and bottoms within 35 % of the taller. */
const PAIR_SIZE_SHARE = 0.35;
/** `]` stands at least this far right of `[`. */
export const BRACKET_MIN_GAP = 20;
/** The rectangle between the brackets is widened by this much on every side. */
export const BRACKET_SLACK = 8;
/** A stroke of a `+` is at most this long. */
export const SIGN_MAX = 130;
const PLUS_STROKE_MIN = 10;
/** A sign stands left of `[`: its right edge at most this far past `[`'s upright. */
const SIGN_SLACK = 10;
/** And not farther left of `[` than this. */
export const SIGN_REACH = 200;

export type BracketSide = 'open' | 'close';

export type Bracket = {
  side: BracketSide;
  /** The upright's x (the middle half's mean). */
  x: number;
  top: number;
  bottom: number;
  rect: Rect;
};

export type BracketPair = {
  open: Bracket;
  close: Bracket;
  /** The rectangle between them: the text's place. */
  rect: Rect;
};

export type BracketSign = 'plus' | 'circle';

/** Whether a rect may hold a bracket: tall enough and taller than wide. A cheap test before points. */
export function isBracketSizedRect(rect: Rect): boolean {
  const height = rect.bottom - rect.top;
  const width = rect.right - rect.left;
  return height >= BRACKET_MIN_HEIGHT && width <= BRACKET_HOOK_MAX + Math.max(UPRIGHT_SPREAD_MIN, height * UPRIGHT_SPREAD_SHARE) + 10;
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * Whether the hook at the start of `points` runs flat before it turns into the upright at `x`:
 * halfway in, it is still near its end's height. A parenthesis bends all along and fails.
 */
function isFlatHook(points: Point[], x: number): boolean {
  const end = points[0];
  const hook = Math.abs(end.x - x);
  const half = points.find(point => Math.abs(point.x - x) <= hook / 2);
  return !!half && Math.abs(half.y - end.y) <= Math.max(HOOK_BEND_MIN, hook * HOOK_BEND_SHARE);
}

/**
 * A `[` or `]` drawn in one stroke: an upright whose middle half is nearly straight, and both ends
 * hooked to the same side, one at the top and one at the bottom. Null for anything else.
 */
export function analyzeBracket(points: Point[] | null): Bracket | null {
  if (!points || points.length < 4) {
    return null;
  }
  const rect = boundsOfPoints(points) as Rect;
  const height = rect.bottom - rect.top;
  if (height < BRACKET_MIN_HEIGHT) {
    return null;
  }
  const middle = points.filter(point => point.y >= rect.top + height * 0.25 && point.y <= rect.bottom - height * 0.25);
  if (middle.length < 2) {
    return null;
  }
  const xs = middle.map(point => point.x);
  if (Math.max(...xs) - Math.min(...xs) > Math.max(UPRIGHT_SPREAD_MIN, height * UPRIGHT_SPREAD_SHARE)) {
    return null;
  }
  const x = mean(xs);
  const first = points[0];
  const last = points[points.length - 1];
  const topBand = rect.top + height * END_BAND_SHARE;
  const bottomBand = rect.bottom - height * END_BAND_SHARE;
  const [topEnd, bottomEnd] = first.y <= last.y ? [first, last] : [last, first];
  if (topEnd.y > topBand || bottomEnd.y < bottomBand) {
    return null;
  }
  const topHook = topEnd.x - x;
  const bottomHook = bottomEnd.x - x;
  if (Math.sign(topHook) !== Math.sign(bottomHook)) {
    return null;
  }
  const hookOk = (length: number, rise: number) =>
    length >= BRACKET_HOOK_MIN && length <= BRACKET_HOOK_MAX && rise <= length * HOOK_MAX_SLOPE + HOOK_SLOPE_SLACK;
  if (!hookOk(Math.abs(topHook), topEnd.y - rect.top) || !hookOk(Math.abs(bottomHook), rect.bottom - bottomEnd.y)) {
    return null;
  }
  const fromTop = first.y <= last.y ? points : [...points].reverse();
  if (!isFlatHook(fromTop, x) || !isFlatHook([...fromTop].reverse(), x)) {
    return null;
  }
  return {side: topHook > 0 ? 'open' : 'close', x, top: rect.top, bottom: rect.bottom, rect};
}

/**
 * Two brackets written one right after the other (the caller passes strokes next in writing
 * order), one `[` and one `]` in either order, `]` right of `[`, about the same height and on the
 * same lines.
 */
export function pairBrackets(a: Bracket, b: Bracket): BracketPair | null {
  if (a.side === b.side) {
    return null;
  }
  const [open, close] = a.side === 'open' ? [a, b] : [b, a];
  if (close.x - open.x < BRACKET_MIN_GAP) {
    return null;
  }
  const heightA = open.bottom - open.top;
  const heightB = close.bottom - close.top;
  const taller = Math.max(heightA, heightB);
  if (
    Math.min(heightA, heightB) < taller * (1 - PAIR_SIZE_SHARE) ||
    Math.abs(open.top - close.top) > taller * PAIR_SIZE_SHARE ||
    Math.abs(open.bottom - close.bottom) > taller * PAIR_SIZE_SHARE
  ) {
    return null;
  }
  return {
    open,
    close,
    rect: {
      left: open.x - BRACKET_SLACK,
      right: close.x + BRACKET_SLACK,
      top: Math.min(open.top, close.top) - BRACKET_SLACK,
      bottom: Math.max(open.bottom, close.bottom) + BRACKET_SLACK,
    },
  };
}

/** Whether a sign's rect stands where a sign belongs: left of `[`, within the pair's height. */
export function isAtSignPlace(rect: Rect, pair: BracketPair): boolean {
  const centerY = (rect.top + rect.bottom) / 2;
  return (
    rect.right <= pair.open.x + SIGN_SLACK &&
    rect.right >= pair.open.x - SIGN_REACH &&
    centerY >= pair.rect.top &&
    centerY <= pair.rect.bottom
  );
}

type Segment = {a: Point; b: Point; length: number};

/** A stroke as one straight segment, or null when it bends (path at most 25 % longer than its chord). */
function straightSegment(points: Point[] | null): Segment | null {
  if (!points || points.length < 2) {
    return null;
  }
  const a = points[0];
  const b = points[points.length - 1];
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  let path = 0;
  for (let index = 1; index < points.length; index += 1) {
    path += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
  }
  return length >= PLUS_STROKE_MIN && length <= SIGN_MAX && path <= length * 1.25 + 4 ? {a, b, length} : null;
}

/** Where two segments cross, as shares along each (0..1), or null when they don't. */
function crossing(p: Segment, q: Segment): {s: number; t: number} | null {
  const rx = p.b.x - p.a.x;
  const ry = p.b.y - p.a.y;
  const sx = q.b.x - q.a.x;
  const sy = q.b.y - q.a.y;
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) < 1e-6) {
    return null;
  }
  const qx = q.a.x - p.a.x;
  const qy = q.a.y - p.a.y;
  const s = (qx * sy - qy * sx) / denominator;
  const t = (qx * ry - qy * rx) / denominator;
  return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? {s, t} : null;
}

/** A `+`: two straight strokes written one after the other, crossing near their middles at roughly right angles. */
export function isPlus(first: MarkStroke, second: MarkStroke): boolean {
  const p = straightSegment(first.points);
  const q = straightSegment(second.points);
  if (!p || !q) {
    return false;
  }
  const cross = crossing(p, q);
  if (!cross || cross.s < 0.2 || cross.s > 0.8 || cross.t < 0.2 || cross.t > 0.8) {
    return false;
  }
  const cos =
    Math.abs((p.b.x - p.a.x) * (q.b.x - q.a.x) + (p.b.y - p.a.y) * (q.b.y - q.a.y)) / (p.length * q.length);
  return cos <= Math.cos((60 * Math.PI) / 180);
}

/** The sign among the strokes written right after the pair (or right before it): `+` or circle, else null. */
export function readSign(candidates: MarkStroke[], pair: BracketPair): {sign: BracketSign; strokes: MarkStroke[]} | null {
  const placed = candidates.filter(stroke => isAtSignPlace(stroke.rect, pair));
  for (let index = 0; index + 1 < placed.length; index += 1) {
    if (placed[index + 1].numInPage === placed[index].numInPage + 1 || candidates.indexOf(placed[index + 1]) === candidates.indexOf(placed[index]) + 1) {
      if (isPlus(placed[index], placed[index + 1])) {
        return {sign: 'plus', strokes: [placed[index], placed[index + 1]]};
      }
    }
  }
  const circle = placed.find(stroke => isNumberCircleShape(stroke));
  return circle ? {sign: 'circle', strokes: [circle]} : null;
}
