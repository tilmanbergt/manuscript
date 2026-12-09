import type {Point, Rect} from './textboxModel';

/**
 * How pen edits are recognized on the page (technical-design-pen-edits.md §3.1, §3.2): their ids,
 * the `userData` the plugin writes into its own page elements (tag icon, number textboxes), the
 * icon shapes and where icon and numbers go.
 *
 * The page is the truth for which pen edits exist: an entry belongs to a page when its tag icon is
 * found there by `userData`.
 */

/**
 * What a tagged snippet is, decided by the mark written just before it: a replace mark makes a
 * replacement, a caret an insertion. 'unpaired' until a mark is found or selected. A comment or
 * an image is a note: tagged handwriting that needs no mark (technical-design-comments-images.md
 * §2.1); it is never a change.
 */
export type PenEditKind = 'replacement' | 'insertion' | 'unpaired' | NoteKind;

/** The kinds of a note: handwriting that belongs to a paragraph and never changes the text. */
export type NoteKind = 'comment' | 'image';

export function isNoteKind(kind: string): kind is NoteKind {
  return kind === 'comment' || kind === 'image';
}

/**
 * What a tagged page element is: the badge at the snippet (its shape is the entry's anchor on the
 * page) and its number, the badge at the mark and its number, and the user's own strokes the tag
 * marked: the snippet's handwriting and the replace mark.
 */
export type PenEditRole = 'snippet' | 'snippetnum' | 'markring' | 'marknum' | 'stroke' | 'mark';

const ROLES: readonly PenEditRole[] = ['snippet', 'snippetnum', 'markring', 'marknum', 'stroke', 'mark'];

export const PEN_EDIT_USERDATA_PREFIX = 'tbh:pe:';

export const PEN_EDIT_ID_PREFIX = 'pe-';
const PEN_EDIT_ID_RE = /^pe-\d{8}-\d{6}-\d{3}$/;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 'pe-YYYYMMDD-HHmmss-NNN' in local time plus three random digits. */
export function newPenEditId(now: Date, random: () => number = Math.random): string {
  const nnn = String(Math.floor(random() * 1000) % 1000).padStart(3, '0');
  return (
    `${PEN_EDIT_ID_PREFIX}${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-` +
    `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}-${nnn}`
  );
}

export function isPenEditId(value: string): boolean {
  return PEN_EDIT_ID_RE.test(value);
}

/** 'tbh:pe:<id>:<role>' */
export function penEditUserData(id: string, role: PenEditRole): string {
  return `${PEN_EDIT_USERDATA_PREFIX}${id}:${role}`;
}

/** 'tbh:pe:<id>:<role>' -> {id, role}; anything else -> null. */
export function parsePenEditUserData(value: unknown): {id: string; role: PenEditRole} | null {
  if (typeof value !== 'string' || !value.startsWith(PEN_EDIT_USERDATA_PREFIX)) {
    return null;
  }
  const rest = value.slice(PEN_EDIT_USERDATA_PREFIX.length);
  const colon = rest.lastIndexOf(':');
  if (colon <= 0) {
    return null;
  }
  const id = rest.slice(0, colon);
  const role = rest.slice(colon + 1) as PenEditRole;
  if (!isPenEditId(id) || !ROLES.includes(role)) {
    return null;
  }
  return {id, role};
}

/** True for every page element that carries a pen-edit tag, including the user's tagged strokes. */
export function isPenEditElement(element: {userData?: unknown}): boolean {
  return parsePenEditUserData(element.userData) !== null;
}

/** True for the badges and numbers the plugin placed itself (not the user's strokes). */
export function isPenEditDecoration(element: {userData?: unknown}): boolean {
  const role = parsePenEditUserData(element.userData)?.role;
  return role === 'snippet' || role === 'snippetnum' || role === 'markring' || role === 'marknum';
}

// ---------------------------------------------------------------------------
// Badges: a number inside a circle (replacement, at the snippet and at the mark) or a diamond
// (insertion)

/** Font size of the numbers at marks: readable, but small enough to stay off the text around them. */
export const PEN_EDIT_NUMBER_FONT_SIZE = 20;
/** Font size of the number (or "?", "C") beside tagged handwriting, which has more room. */
export const SNIPPET_NUMBER_FONT_SIZE = 24;
/** A one- or two-digit textbox at or below this size counts as a pen-edit number (older ones were 28). */
export const PEN_EDIT_NUMBER_MAX_FONT_SIZE = 30;
/** A ring's size at a mark; older pages keep their larger ones (48), found by `userData`. */
export const BADGE_SIZE_PX = 32;
/** The sign's size beside tagged handwriting (technical-design-mark-number-circles.md §9). */
export const SNIPPET_BADGE_SIZE_PX = 40;

/** The font size of a pen-edit number by its role: beside tagged handwriting, or at a mark. */
export function numberFontSize(role: string): number {
  return role === 'snippetnum' ? SNIPPET_NUMBER_FONT_SIZE : PEN_EDIT_NUMBER_FONT_SIZE;
}
const BADGE_INSET_PX = 4;

/** Rough width of one digit at the number font size, to centre the number in its badge. */
const DIGIT_WIDTH_PX = 11;

/** The letter in a comment's speech bubble. */
export const COMMENT_SIGN_TEXT = 'C';

/**
 * What the ring shows for "Insert right here" (technical-design-place-here-pin.md): drawn as a pin
 * (`digitGlyphs.ts`); as text, in a textbox or on a screen, "●" (known to show on the A5 X).
 */
export const PLACE_HERE_TEXT = '●';

/**
 * Second guard next to `userData`: a textbox holding only a one- or two-digit number, the "?"
 * of text without a mark, the "●" of text inserted right here, or a comment's "C", in a small font
 * is treated as a pen-edit number
 * even if the host dropped its `userData`.
 */
export function looksLikePenEditNumber(text: string | null | undefined, fontSize: number | null | undefined): boolean {
  return (
    typeof text === 'string' &&
    /^(\d{1,2}|\?|●|C)$/.test(text.trim()) &&
    typeof fontSize === 'number' &&
    fontSize > 0 &&
    fontSize <= PEN_EDIT_NUMBER_MAX_FONT_SIZE
  );
}

/**
 * What a tagged text's ring says: its number; "?" for text without a mark; the pin ("●") for text
 * the user chose to insert right here (`here`), which has no mark and needs none.
 */
export function penEditNumberText(number: number | null, here = false): string {
  if (here) {
    return PLACE_HERE_TEXT;
  }
  return number === null ? '?' : String(number);
}

/** One more than the highest number in use; 1 on a page without pen edits. */
export function nextPenEditNumber(numbersInUse: number[]): number {
  return numbersInUse.reduce((highest, n) => (Number.isFinite(n) && n > highest ? n : highest), 0) + 1;
}

const SNIPPET_BADGE_GAP_PX = 8;

/**
 * The handwriting's own outline: the union of its strokes' rects (empty ones left out), so the
 * sign sits by the writing, not by the lasso's rect, which can start far left of it
 * (technical-design-mark-number-circles.md §10). `fallback` when no stroke has a rect.
 */
export function handwritingBounds(strokeRects: Rect[], fallback: Rect): Rect {
  const rects = strokeRects.filter(rect => rect.right > rect.left || rect.bottom > rect.top);
  if (rects.length === 0) {
    return fallback;
  }
  return {
    left: Math.min(...rects.map(rect => rect.left)),
    top: Math.min(...rects.map(rect => rect.top)),
    right: Math.max(...rects.map(rect => rect.right)),
    bottom: Math.max(...rects.map(rect => rect.bottom)),
  };
}

/**
 * The snippet's badge: right to the left of the snippet, centred on its height. Without room on
 * the left it goes top left inside the lasso rect.
 */
export function snippetBadgeRect(lasso: Rect, size = SNIPPET_BADGE_SIZE_PX): Rect {
  const centerY = (lasso.top + lasso.bottom) / 2;
  const right = Math.round(lasso.left - SNIPPET_BADGE_GAP_PX);
  if (right - size >= 0) {
    const top = Math.max(0, Math.round(centerY - size / 2));
    return {left: right - size, top, right, bottom: top + size};
  }
  const width = Math.max(1, lasso.right - lasso.left);
  const height = Math.max(1, lasso.bottom - lasso.top);
  const s = Math.min(size, width, height);
  const left = lasso.left + Math.min(BADGE_INSET_PX, Math.max(0, width - s));
  const top = lasso.top + Math.min(BADGE_INSET_PX, Math.max(0, height - s));
  return {left: Math.round(left), top: Math.round(top), right: Math.round(left + s), bottom: Math.round(top + s)};
}

/** Space between a mark and the plugin's ring beside it. */
export const RING_GAP_PX = 4;

/**
 * The ring beside a mark (technical-design-mark-number-circles.md §3.2): its centre at `centerY`,
 * its left edge `gap` right of the mark's span there (`right`), so it touches neither the mark nor
 * the text it marks. Mirrored left of `left` when it would leave the page.
 */
export function ringBeside(
  mark: {centerY: number; left: number; right: number},
  size: number,
  pageWidth: number,
  gap = RING_GAP_PX,
): Rect {
  let left = Math.round(mark.right + gap);
  if (pageWidth > 0 && left + size > pageWidth) {
    left = Math.round(mark.left - gap - size);
  }
  left = Math.max(0, left);
  const top = Math.max(0, Math.round(mark.centerY - size / 2));
  return {left, top, right: left + size, bottom: top + size};
}

/**
 * NOTE draws a textbox's text a little right of and above its rect's corner; measured on the A5 X
 * at size 28 (digit 12 px right of and 2 px above the circle's centre), given here for size 20 and
 * scaled with the font size.
 */
const NUMBER_TEXT_OFFSET_X = 9;
const NUMBER_TEXT_OFFSET_Y = 3;
const NUMBER_BOX_HEIGHT = 30;

/** The number textbox centred in a badge or in the loop the user drew. */
export function badgeNumberRect(badge: Rect, number: number | null, fontSize = PEN_EDIT_NUMBER_FONT_SIZE): Rect {
  return badgeTextRect(badge, penEditNumberText(number), fontSize);
}

/** A small textbox holding `text` (a number, "?" or "C") in `fontSize`, centred in `badge`. */
export function badgeTextRect(badge: Rect, text: string, fontSize = PEN_EDIT_NUMBER_FONT_SIZE): Rect {
  const scale = fontSize / PEN_EDIT_NUMBER_FONT_SIZE;
  const digit = DIGIT_WIDTH_PX * scale;
  const offsetX = NUMBER_TEXT_OFFSET_X * scale;
  const height = Math.round(NUMBER_BOX_HEIGHT * scale);
  const digits = text.length;
  const cx = (badge.left + badge.right) / 2;
  const cy = (badge.top + badge.bottom) / 2;
  const left = Math.max(0, Math.round(cx - (digits * digit) / 2 - offsetX));
  const top = Math.max(0, Math.round(cy - height / 2 + NUMBER_TEXT_OFFSET_Y * scale));
  return {left, top, right: Math.round(left + digits * digit + 2 * offsetX + 8 * scale), bottom: top + height};
}

/** A closed circle (24 points) filling `box`. */
export function circlePolygon(box: Rect): Point[] {
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  const r = Math.min(box.right - box.left, box.bottom - box.top) / 2;
  const points: Point[] = [];
  for (let i = 0; i <= 24; i += 1) {
    const angle = (i / 24) * 2 * Math.PI;
    points.push({x: Math.round(cx + r * Math.cos(angle)), y: Math.round(cy + r * Math.sin(angle))});
  }
  return points;
}

/**
 * The snippet badge's outline: one circle for every snippet. The mark beside the text (loop or
 * caret) already says what kind it is, and a snippet whose mark is selected later keeps its badge.
 * Diamonds from earlier builds are still found: badges are recognized by `userData`, not shape.
 */
export function snippetBadgePolygon(box: Rect): Point[] {
  return circlePolygon(box);
}

// ---------------------------------------------------------------------------
// Signs of notes (technical-design-comments-images.md §3.2). Circles mean one thing only: the
// number of a tagged text. A comment's sign is a speech bubble with "C", an image's a plain double
// frame; both have straight edges and corners, so neither reads as the ring at a glance.

/** Share of a bubble's height its tail takes at the lower left. */
const BUBBLE_TAIL_SHARE = 0.25;
/** Corner radius of the bubble's body, as a share of its smaller side. */
const BUBBLE_CORNER_SHARE = 0.2;
/** How far the inner square of the image frame sits inside the outer one, as a share of its side. */
const FRAME_INSET_SHARE = 0.18;

/** The body of a comment's bubble: the box without its tail. The "C" is centred in it. */
export function bubbleBody(box: Rect): Rect {
  const height = box.bottom - box.top;
  return {left: box.left, top: box.top, right: box.right, bottom: Math.round(box.bottom - height * BUBBLE_TAIL_SHARE)};
}

/**
 * A speech bubble filling `box`: a rounded rectangle (its body, the upper three quarters) with a
 * small tail down to the lower left corner. One closed outline, drawn clockwise from the top left.
 */
export function bubblePolygon(box: Rect): Point[] {
  const body = bubbleBody(box);
  const width = body.right - body.left;
  const r = Math.round(Math.min(width, body.bottom - body.top) * BUBBLE_CORNER_SHARE);
  const corner = (cx: number, cy: number, from: number): Point[] =>
    [0, 1, 2, 3].map(step => {
      const angle = ((from + step * 30) * Math.PI) / 180;
      return {x: Math.round(cx + r * Math.cos(angle)), y: Math.round(cy + r * Math.sin(angle))};
    });
  const tailLeft = Math.round(body.left + width * 0.2);
  const tailRight = Math.round(body.left + width * 0.45);
  return [
    ...corner(body.left + r, body.top + r, 180),
    ...corner(body.right - r, body.top + r, 270),
    ...corner(body.right - r, body.bottom - r, 0),
    {x: tailRight, y: body.bottom},
    {x: box.left, y: box.bottom},
    {x: tailLeft, y: body.bottom},
    ...corner(body.left + r, body.bottom - r, 90),
    {x: body.left, y: body.top + r},
  ];
}

/**
 * A plain double frame filling `box`: the outer square, a short join to the inner square, the
 * inner square, and back - one outline, so it is one element like every sign. No glyph inside, so
 * it doesn't depend on the device font.
 */
export function framePolygon(box: Rect): Point[] {
  const inset = Math.round(Math.min(box.right - box.left, box.bottom - box.top) * FRAME_INSET_SHARE);
  const outer = {left: box.left, top: box.top, right: box.right, bottom: box.bottom};
  const inner = {left: box.left + inset, top: box.top + inset, right: box.right - inset, bottom: box.bottom - inset};
  return [
    {x: outer.left, y: outer.top},
    {x: outer.right, y: outer.top},
    {x: outer.right, y: outer.bottom},
    {x: outer.left, y: outer.bottom},
    {x: outer.left, y: outer.top},
    {x: inner.left, y: inner.top},
    {x: inner.left, y: inner.bottom},
    {x: inner.right, y: inner.bottom},
    {x: inner.right, y: inner.top},
    {x: inner.left, y: inner.top},
  ];
}

/**
 * The sign at a tagged text and what it says: a ring with the number ("?" without a mark), a
 * bubble with "C" for a comment, the frame alone for an image. `textRect` is where its textbox
 * goes, `textIn` the shape drawn text is centred in; both null when the sign has no text.
 */
export function snippetSign(
  kind: PenEditKind,
  box: Rect,
  number: number | null,
  here = false,
): {points: Point[]; text: string | null; textRect: Rect | null; textIn: Rect | null} {
  if (kind === 'comment') {
    const body = bubbleBody(box);
    return {points: bubblePolygon(box), text: COMMENT_SIGN_TEXT, textRect: badgeTextRect(body, COMMENT_SIGN_TEXT, SNIPPET_NUMBER_FONT_SIZE), textIn: body};
  }
  if (kind === 'image') {
    return {points: framePolygon(box), text: null, textRect: null, textIn: null};
  }
  const text = penEditNumberText(number, here);
  return {points: snippetBadgePolygon(box), text, textRect: badgeTextRect(box, text, SNIPPET_NUMBER_FONT_SIZE), textIn: box};
}

/** Bounds of a polygon's points (a badge's current place on the page). */
export function boundsOfPoints(points: Point[]): Rect | null {
  if (points.length === 0) {
    return null;
  }
  return {
    left: Math.min(...points.map(p => p.x)),
    top: Math.min(...points.map(p => p.y)),
    right: Math.max(...points.map(p => p.x)),
    bottom: Math.max(...points.map(p => p.y)),
  };
}
