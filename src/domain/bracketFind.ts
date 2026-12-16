import {rectCenter, unionRects} from './geometry';
import {readLookBack, type TakenMarks} from './marks/pass1';
import type {Reading} from './marks/reading';
import type {MarkStroke} from './marks/markStroke';
import {
  analyzeBracket,
  isBracketSizedRect,
  pairBrackets,
  readSign,
  type Bracket,
  type BracketPair,
  type BracketSign,
} from './marks/shapes/bracket';
import {storedMarkOf} from './marks/storedMark';
import {kindOfMark, type BracketWait} from './penEditModel';
import {SNIPPET_BADGE_SIZE_PX, snippetBadgeRect, type PenEditKind} from './penEditTags';
import type {Rect} from './textboxModel';

/**
 * Handwriting in brackets (technical-design-bracket-text.md §4): from strokes in writing order,
 * the pairs of brackets written one right after the other, the text inside each, the sign drawn
 * right after them and, for a circle, the mark written right before the text or between the text
 * and the brackets. Pure.
 */

/** Strokes right before the text that may hold its mark. */
export const LOOK_BACK_STROKES = 6;
/** Strokes right after (or before) the pair that may be its sign: a `+` has two. */
const SIGN_STROKES = 2;

/**
 * What becomes of the text: a new paragraph where it is (`+`), the text of the mark (circle with a
 * mark), or text waiting under To decide (no sign, or a circle without a mark before it).
 */
export type BracketOutcome = 'here' | 'mark' | 'noSign' | 'noMark';

export type BracketFind = {
  pair: BracketPair;
  /** The two bracket strokes' ids. */
  bracketIds: [string, string];
  sign: BracketSign | null;
  signStrokes: MarkStroke[];
  /** The handwriting inside the brackets, in writing order. */
  text: MarkStroke[];
  /** The mark's reading, kept whatever the sign; only a circle uses it. */
  reading: Reading | null;
  outcome: BracketOutcome;
};

/** The brackets of a stroke, read once. */
function bracketOf(stroke: MarkStroke, cache: Map<string, Bracket | null>): Bracket | null {
  if (!cache.has(stroke.id)) {
    cache.set(stroke.id, !stroke.straightLine && isBracketSizedRect(stroke.rect) ? analyzeBracket(stroke.points) : null);
  }
  return cache.get(stroke.id) ?? null;
}

/** Strokes worth reading points for: the bracket-sized ones written one right after another. */
export function bracketCandidateIndexes(rects: Array<Rect | null>): number[] {
  const sized = rects.map(rect => !!rect && isBracketSizedRect(rect));
  const wanted: number[] = [];
  sized.forEach((ok, index) => {
    if (ok && (sized[index - 1] || sized[index + 1])) {
      wanted.push(index);
    }
  });
  return wanted;
}

function inside(rect: Rect, box: Rect): boolean {
  const center = rectCenter(rect);
  return center.x >= box.left && center.x <= box.right && center.y >= box.top && center.y <= box.bottom;
}

function outcomeOf(sign: BracketSign | null, reading: Reading | null): BracketOutcome {
  if (sign === 'plus') {
    return 'here';
  }
  if (sign === 'circle') {
    return reading ? 'mark' : 'noMark';
  }
  return 'noSign';
}

/**
 * Every bracket pair in `strokes` (the page's free strokes, in writing order) with its text, sign
 * and mark. A pair without handwriting inside is none. `taken`: marks other texts already have.
 */
export function findBrackets(strokes: MarkStroke[], taken: TakenMarks): BracketFind[] {
  const cache = new Map<string, Bracket | null>();
  const finds: BracketFind[] = [];
  const used = new Set<string>();
  for (let index = 0; index + 1 < strokes.length; index += 1) {
    const a = strokes[index];
    const b = strokes[index + 1];
    if (used.has(a.id) || used.has(b.id)) {
      continue;
    }
    const first = bracketOf(a, cache);
    const second = first ? bracketOf(b, cache) : null;
    const pair = first && second ? pairBrackets(first, second) : null;
    if (!pair) {
      continue;
    }
    const after = strokes.slice(index + 2, index + 2 + SIGN_STROKES);
    const before = strokes.slice(Math.max(0, index - SIGN_STROKES), index);
    const signRead = readSign(after, pair) ?? readSign(before, pair);
    const signIds = new Set((signRead?.strokes ?? []).map(stroke => stroke.id));
    const text = strokes.filter(
      (stroke, at) => at !== index && at !== index + 1 && !signIds.has(stroke.id) && !used.has(stroke.id) && inside(stroke.rect, pair.rect),
    );
    if (text.length === 0) {
      continue;
    }
    const textIds = new Set(text.map(stroke => stroke.id));
    const order = new Map(strokes.map((stroke, at) => [stroke.id, at]));
    const firstText = Math.min(...text.map(stroke => order.get(stroke.id) as number));
    const lastText = Math.max(...text.map(stroke => order.get(stroke.id) as number));
    const between = lastText < index ? strokes.slice(lastText + 1, index).filter(stroke => !signIds.has(stroke.id) && !textIds.has(stroke.id)) : [];
    const before6 = strokes.slice(Math.max(0, firstText - LOOK_BACK_STROKES), firstText).filter(stroke => !textIds.has(stroke.id));
    const reading = (between.length > 0 ? readLookBack(between, taken) : null) ?? (before6.length > 0 ? readLookBack(before6, taken) : null);
    finds.push({
      pair,
      bracketIds: [a.id, b.id],
      sign: signRead?.sign ?? null,
      signStrokes: signRead?.strokes ?? [],
      text,
      reading,
      outcome: outcomeOf(signRead?.sign ?? null, reading),
    });
    [a, b, ...text, ...(signRead?.strokes ?? [])].forEach(stroke => used.add(stroke.id));
    if (reading && signRead?.sign === 'circle') {
      reading.strokes.forEach(id => used.add(id));
    }
    index += 1;
  }
  return finds;
}

/** The rect of the find's handwriting. */
export function textBounds(find: BracketFind): Rect {
  return unionRects(find.text.map(stroke => stroke.rect)) ?? find.pair.rect;
}

/**
 * Where the plugin's sign goes: around the user's circle; beside the `+` (left of it, or on it at
 * the page's edge); for text waiting under To decide, beside `[`.
 */
export function bracketBadgeRect(find: BracketFind): Rect {
  const signRect = unionRects(find.signStrokes.map(stroke => stroke.rect));
  if (find.sign === 'circle' && signRect) {
    const center = rectCenter(signRect);
    const size = Math.max(SNIPPET_BADGE_SIZE_PX, signRect.right - signRect.left, signRect.bottom - signRect.top) + 8;
    const half = Math.round(size / 2);
    return {left: Math.round(center.x) - half, top: Math.round(center.y) - half, right: Math.round(center.x) + half, bottom: Math.round(center.y) + half};
  }
  if (find.sign === 'plus' && signRect) {
    return snippetBadgeRect(signRect);
  }
  return snippetBadgeRect(find.pair.open.rect);
}

/** The text's strokes by place, sorted: tells whether the handwriting changed. */
export function bracketFingerprint(rects: Rect[]): string {
  return rects
    .map(rect => `${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.right)},${Math.round(rect.bottom)}`)
    .sort()
    .join(';');
}

/** What a find is written as (technical-design-bracket-text.md §6, §7). */
export type BracketPlan = {
  kind: PenEditKind;
  /** A new paragraph right where the handwriting is (the pin). */
  here: boolean;
  /** Why the text waits under To decide; null when it doesn't. */
  bracket: BracketWait | null;
  /** The mark the text belongs to (circle with a mark only). */
  reading: Reading | null;
  /** Ids of the strokes by their role: the text, its mark, and brackets and sign. */
  textIds: string[];
  markIds: string[];
  frameIds: string[];
};

export function bracketPlan(find: BracketFind): BracketPlan {
  const textIds = find.text.map(stroke => stroke.id);
  const frameIds = [...find.bracketIds, ...find.signStrokes.map(stroke => stroke.id)];
  if (find.outcome === 'here') {
    return {kind: 'insertion', here: true, bracket: null, reading: null, textIds, markIds: [], frameIds};
  }
  if (find.outcome === 'mark' && find.reading) {
    const mark = storedMarkOf(find.reading);
    if (mark) {
      return {kind: kindOfMark(mark), here: false, bracket: null, reading: find.reading, textIds, markIds: [...find.reading.strokes], frameIds};
    }
  }
  return {kind: 'unpaired', here: false, bracket: find.outcome === 'noSign' ? 'noSign' : 'noMark', reading: null, textIds, markIds: [], frameIds};
}

function pairAt(strokes: MarkStroke[], at: number): BracketPair | null {
  const a = strokes[at];
  const b = strokes[at + 1];
  if (!a || !b || a.straightLine || b.straightLine || !isBracketSizedRect(a.rect) || !isBracketSizedRect(b.rect)) {
    return null;
  }
  const first = analyzeBracket(a.points);
  const second = first ? analyzeBracket(b.points) : null;
  return first && second ? pairBrackets(first, second) : null;
}

/**
 * Whether the newest stroke (last of `newest`, the page's strokes in writing order) finishes
 * brackets with their sign (technical-design-bracket-text.md §6): the sign's last stroke right
 * after the brackets, or the second bracket right after the sign. Brackets alone don't: they wait
 * for a sign, or for the Review.
 */
export function finishesBracketSign(newest: MarkStroke[]): boolean {
  const n = newest.length;
  const signAfter = (pairStart: number, sign: MarkStroke[]) => {
    const pair = pairAt(newest, pairStart);
    const read = pair ? readSign(sign, pair) : null;
    return !!read && read.strokes.includes(newest[n - 1]);
  };
  if (n >= 3 && signAfter(n - 3, newest.slice(n - 1))) {
    return true;
  }
  if (n >= 4 && signAfter(n - 4, newest.slice(n - 2))) {
    return true;
  }
  const pair = n >= 3 ? pairAt(newest, n - 2) : null;
  return !!pair && !!readSign(newest.slice(Math.max(0, n - 4), n - 2), pair);
}
