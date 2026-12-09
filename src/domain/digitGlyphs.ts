/**
 * Drawn numbers (technical-design-drawn-numbers-and-index.md §3): the digits, "?" and the comment's
 * "C" as single pen lines, put on the page as geometry polygons like the rings. A polygon is closed,
 * so each open line is drawn out and back: the closing line runs over the line itself and NOTE shows
 * an open line. Pure.
 */
import type {Point, Rect} from './textboxModel';

/** A glyph's lines in a unit box: x 0..GLYPH_WIDTH, y 0..1 downwards; one line per element. */
type Glyph = {lines: Point[][]; closed?: boolean};

/** Width of a glyph per unit of height. */
export const GLYPH_WIDTH = 0.6;
/** Space between two glyphs per unit of height. */
const GLYPH_GAP = 0.18;
/** A glyph's height as a share of the box it is centred in. */
const GLYPH_HEIGHT_SHARE = 0.5;
/** The tallest glyph beside tagged handwriting and at a mark, in page pixels. */
export const SNIPPET_GLYPH_MAX_PX = 20;
export const MARK_GLYPH_MAX_PX = 16;

const p = (x: number, y: number): Point => ({x, y});
const line = (...points: Array<[number, number]>): Point[] => points.map(([x, y]) => p(x, y));

function ellipse(cx: number, cy: number, rx: number, ry: number, steps: number): Point[] {
  const points: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = -Math.PI / 2 + (i / steps) * 2 * Math.PI;
    points.push(p(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)));
  }
  return points;
}

/** A pin's outline, closed: from the tip up the left side, over the head, down the right side to the tip. */
function pinOutline(): Point[] {
  const head: Point[] = [];
  for (let degrees = 140; degrees <= 400; degrees += 20) {
    const angle = (degrees * Math.PI) / 180;
    head.push(p(0.3 + 0.28 * Math.cos(angle), 0.3 + 0.28 * Math.sin(angle)));
  }
  return [p(0.3, 1), ...head, p(0.3, 1)];
}

const GLYPHS: Record<string, Glyph> = {
  '0': {lines: [ellipse(0.3, 0.5, 0.27, 0.48, 16)], closed: true},
  '1': {lines: [line([0.1, 0.24], [0.34, 0.02], [0.34, 1])]},
  '2': {lines: [line([0.05, 0.24], [0.14, 0.08], [0.3, 0.02], [0.46, 0.08], [0.55, 0.23], [0.52, 0.39], [0.05, 1], [0.59, 1])]},
  '3': {
    lines: [
      line([0.06, 0.12], [0.2, 0.03], [0.38, 0.03], [0.52, 0.14], [0.52, 0.32], [0.4, 0.45], [0.22, 0.48], [0.42, 0.52], [0.56, 0.66], [0.55, 0.85], [0.4, 0.98], [0.2, 0.98], [0.04, 0.88]),
    ],
  },
  // The open German 4 in one line: the left arm down, across, back to the stem, up and down it.
  '4': {lines: [line([0.12, 0.02], [0.04, 0.64], [0.58, 0.64], [0.44, 0.64], [0.44, 0.24], [0.44, 1])]},
  // 5 in one line: the top bar from the right, down, the belly.
  '5': {
    lines: [line([0.54, 0.02], [0.11, 0.02], [0.07, 0.45], [0.25, 0.38], [0.42, 0.42], [0.55, 0.56], [0.56, 0.76], [0.45, 0.93], [0.28, 0.99], [0.1, 0.94], [0.03, 0.84])],
  },
  '6': {
    lines: [
      line([0.5, 0.05], [0.3, 0.02], [0.14, 0.12], [0.05, 0.35], [0.04, 0.65], [0.1, 0.88], [0.28, 0.99], [0.46, 0.92], [0.56, 0.75], [0.52, 0.56], [0.36, 0.47], [0.18, 0.5], [0.06, 0.62]),
    ],
  },
  '7': {lines: [line([0.03, 0.02], [0.58, 0.02], [0.36, 0.42], [0.24, 1])]},
  '8': {
    lines: [
      line([0.3, 0.02], [0.09, 0.11], [0.08, 0.34], [0.3, 0.48], [0.54, 0.62], [0.56, 0.86], [0.3, 0.99], [0.04, 0.86], [0.06, 0.62], [0.3, 0.48], [0.52, 0.34], [0.51, 0.11], [0.3, 0.02]),
    ],
    closed: true,
  },
  '9': {
    lines: [
      line([0.54, 0.38], [0.44, 0.5], [0.26, 0.52], [0.1, 0.44], [0.04, 0.26], [0.12, 0.08], [0.3, 0.02], [0.48, 0.08], [0.56, 0.3], [0.54, 0.62], [0.44, 0.88], [0.26, 0.99], [0.1, 0.94]),
    ],
  },
  // "?" is the one sign with two lines: the hook and the dot.
  '?': {
    lines: [line([0.06, 0.2], [0.16, 0.06], [0.32, 0.02], [0.48, 0.08], [0.55, 0.24], [0.48, 0.4], [0.32, 0.52], [0.3, 0.72]), line([0.3, 0.9], [0.3, 0.98])],
  },
  // "Insert right here" (technical-design-place-here-pin.md): a map pin - the head over its tip,
  // and a small ring in the head. Its text form is "●".
  '●': {lines: [pinOutline(), ellipse(0.3, 0.3, 0.08, 0.08, 8)], closed: true},
  C: {lines: [line([0.56, 0.18], [0.44, 0.05], [0.28, 0.02], [0.12, 0.1], [0.04, 0.3], [0.03, 0.6], [0.1, 0.86], [0.26, 0.98], [0.44, 0.95], [0.57, 0.82])]},
};

/** Whether every character of `text` can be drawn. */
export function canDrawText(text: string): boolean {
  return text.length > 0 && [...text].every(char => GLYPHS[char] !== undefined);
}

/** An open line as a closed polygon: out along the points and back, ending where it started. */
export function outAndBack(points: Point[]): Point[] {
  return [...points, ...points.slice(0, -1).reverse()];
}

/**
 * The polygons that draw `text` centred in `box`: one per glyph line, in page pixels (whole
 * pixels), `maxHeight` the tallest a glyph may be. Characters without a glyph are skipped.
 */
export function glyphPolygons(text: string, box: Rect, maxHeight: number): Point[][] {
  const glyphs = [...text].map(char => GLYPHS[char]).filter((glyph): glyph is Glyph => glyph !== undefined);
  if (glyphs.length === 0) {
    return [];
  }
  const height = Math.min((box.bottom - box.top) * GLYPH_HEIGHT_SHARE, maxHeight);
  const width = glyphs.length * GLYPH_WIDTH * height + (glyphs.length - 1) * GLYPH_GAP * height;
  const left = (box.left + box.right) / 2 - width / 2;
  const top = (box.top + box.bottom) / 2 - height / 2;
  return glyphs.flatMap((glyph, index) => {
    const x0 = left + index * (GLYPH_WIDTH + GLYPH_GAP) * height;
    return glyph.lines.map(glyphLine => {
      const placed = glyphLine.map(point => p(Math.round(x0 + point.x * height), Math.round(top + point.y * height)));
      return glyph.closed ? placed : outAndBack(placed);
    });
  });
}
