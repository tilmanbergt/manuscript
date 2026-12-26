/**
 * Sizes of handwriting shown beside the page (technical-design-large-handwriting.md §2): in the
 * Review's panel and in the larger box left of it. One fitting rule for both, so they scale
 * alike. Pure; sizes in dp, `natural` is the handwriting's size at real size (as on the page).
 */
import {boundsOfFlatLists} from './geometry';
import {STROKE_PADDING} from './strokeDrawing';

export type Size = {width: number; height: number};
export type Fit = Size & {
  /** Drawn size ÷ real size. */
  scale: number;
};

/** The panel's picture is never lower than this: today's strip, so short words look as before. */
export const PANEL_MIN_HEIGHT = 80;
/** Below this panel scale the larger box is offered (and opens while "Read as" is typed). */
export const ZOOM_BELOW = 0.8;
/** The panel's picture is at most this share of the window height. */
export const PANEL_HEIGHT_SHARE = 1 / 3;
/** The box stays in the upper part of the window, so the keyboard opens below it. */
export const BOX_HEIGHT_SHARE = 0.55;

/** The largest size of `natural` that fits `room`, keeping its proportions, at most `maxScale`. */
export function fitHandwriting(natural: Size, room: Size, maxScale = 1): Fit {
  const width = Math.max(1, natural.width);
  const height = Math.max(1, natural.height);
  const scale = Math.max(
    0,
    Math.min(maxScale, room.width / width, room.height / height),
  );
  return {width: width * scale, height: height * scale, scale};
}

/**
 * The panel's picture box: full panel width, its height from the picture's proportions (never
 * more than its real height) between `PANEL_MIN_HEIGHT` and `maxHeight`; `scale` is that of the
 * picture drawn contained in it.
 * Without a natural size yet: today's box, not offered larger.
 */
export function panelFit(
  natural: Size | null,
  panelWidth: number,
  maxHeight: number,
): Fit {
  const width = Math.max(1, panelWidth);
  if (!natural || natural.width <= 0 || natural.height <= 0) {
    return {width, height: PANEL_MIN_HEIGHT, scale: 1};
  }
  const wanted = Math.min(
    (width * natural.height) / natural.width,
    natural.height,
  );
  const height = Math.max(PANEL_MIN_HEIGHT, Math.min(maxHeight, wanted));
  const {scale} = fitHandwriting(natural, {width, height}, Infinity);
  return {width, height, scale};
}

/** Whether the panel shows the handwriting small enough to offer the larger box. */
export function offersLarger(fit: Fit): boolean {
  return fit.scale < ZOOM_BELOW;
}

/** A size in screen pixels (a picture, page pixels) in dp: page pixels are screen pixels. */
export function pixelsToDp(pixels: Size, pixelRatio: number): Size {
  const ratio = pixelRatio > 0 ? pixelRatio : 1;
  return {width: pixels.width / ratio, height: pixels.height / ratio};
}

/** Strokes' real size in dp, with the room `StrokeDrawing` keeps around them; null for none. */
export function strokesNaturalSize(
  strokes: number[][],
  pixelRatio: number,
): Size | null {
  const bounds = boundsOfFlatLists(strokes);
  if (!bounds) {
    return null;
  }
  const size = pixelsToDp(
    {width: bounds.right - bounds.left, height: bounds.bottom - bounds.top},
    pixelRatio,
  );
  return {
    width: size.width + 2 * STROKE_PADDING,
    height: size.height + 2 * STROKE_PADDING,
  };
}
