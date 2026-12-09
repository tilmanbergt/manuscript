/**
 * What the Review's page view draws (technical-design-page-review.md §4.2): the page's textboxes
 * as they will read after Apply, laid out anew in reading order, with the changes marked (new text
 * bold, swapped words italic, the place of removed text as a gap mark, handwriting not read yet as
 * a placeholder), and the margin signs for To decide items and notes. Pure.
 */
import {stackBoxes, type StackBox} from '../blockStacking';
import type {ParagraphResult, ResultSegment} from '../markerDiff';
import type {PageTextbox, ReviewOperationKind} from '../markerTypes';
import {textArea, type PageLayout} from '../pageLayout';
import type {Rect} from '../textboxModel';

/** The placeholder for a pen edit whose text isn't known yet; one fixed string, so it measures as drawn. */
export const BEING_READ = '✎ being read';
/** The placeholder for a pen edit that was read but gave no text. */
export const NOT_READ = '✎ not read';

export type {PageTextbox};

/** A paragraph an insertion between paragraphs creates. */
export type NewParagraphResult = {
  opId: string;
  segments: ResultSegment[];
  /** The textbox it follows, or (when it opens the page) the one it precedes. */
  afterUuid: string | null;
  beforeUuid: string | null;
  left: number;
  width: number;
  fontSize: number;
  fontPath: string | null;
  bold: boolean;
  /** Set for "Insert right here" as a new textbox: it stays where the handwriting is. */
  top?: number;
};

export type PageViewInput = {
  textboxes: PageTextbox[];
  results: Record<string, ParagraphResult>;
  newParagraphs: NewParagraphResult[];
  kindOf: Record<string, ReviewOperationKind>;
  /** Pen edits not ready: whether they are still being recognized (else they gave no text). */
  pendingReading?: Record<string, boolean>;
  /** Ready joins in the order they apply: the lower paragraph's text goes into the upper one. */
  joins?: Array<{opId: string; upperUuid: string; lowerUuid: string; removeHyphen: boolean}>;
};

export type ViewSegmentStyle = 'inserted' | 'moved' | 'muted';
export type ViewSegment = {text: string; style?: ViewSegmentStyle; op?: string};
/** Where a change only removed text: its place in the paragraph's text. */
export type GapMark = {opId: string; index: number};

export type ViewParagraph = {
  /** The textbox's uuid, or the insertion's op id for a new paragraph. */
  id: string;
  uuid: string | null;
  segments: ViewSegment[];
  gaps: GapMark[];
  /** Where it was on the page; for a new paragraph, its left and width at its neighbour's top. */
  rect: Rect;
  fontSize: number;
  fontPath: string | null;
  bold: boolean;
  heading: boolean;
  region: 'text' | 'aside';
  /** Kept where it is (aside, "Insert right here" as a new box) instead of stacked. */
  fixed: boolean;
  changed: boolean;
};

export function viewText(paragraph: {segments: ViewSegment[]}): string {
  return paragraph.segments.map(segment => segment.text).join('');
}

function viewSegments(segments: ResultSegment[], input: PageViewInput): ViewSegment[] {
  const result: ViewSegment[] = [];
  segments.forEach(segment => {
    let next: ViewSegment;
    if (segment.style === 'muted') {
      const reading = segment.op ? input.pendingReading?.[segment.op] ?? true : true;
      next = {text: reading ? BEING_READ : NOT_READ, style: 'muted', ...(segment.op ? {op: segment.op} : {})};
    } else if (segment.style === 'inserted') {
      const moved = segment.op !== undefined && input.kindOf[segment.op] === 'swap';
      next = {text: segment.text, style: moved ? 'moved' : 'inserted', ...(segment.op ? {op: segment.op} : {})};
    } else {
      next = {text: segment.text};
    }
    const previous = result[result.length - 1];
    if (previous && previous.style === next.style && previous.op === next.op && next.style !== 'muted') {
      previous.text += next.text;
    } else {
      result.push(next);
    }
  });
  return result;
}

/**
 * The changes of a result that put no visible text of their own in - removals, and a space put in
 * (Add space): shown as gap marks, a place between words.
 */
function gapMarks(result: ParagraphResult, segments: ViewSegment[]): GapMark[] {
  const withText = new Set(segments.filter(segment => segment.text.trim().length > 0).map(segment => segment.op).filter(Boolean));
  return Object.entries(result.at)
    .filter(([opId]) => !withText.has(opId))
    .map(([opId, index]) => ({opId, index}))
    .sort((a, b) => a.index - b.index);
}

/** The page's paragraphs as they will read, in reading order, new paragraphs at their place. */
export function buildPageView(input: PageViewInput): ViewParagraph[] {
  const paragraphs: ViewParagraph[] = input.textboxes.map(textbox => {
    const result = input.results[textbox.uuid];
    const segments = result ? viewSegments(result.segments, input) : [{text: textbox.text}];
    return {
      id: textbox.uuid,
      uuid: textbox.uuid,
      segments,
      gaps: result ? gapMarks(result, segments) : [],
      rect: {...textbox.rect},
      fontSize: textbox.fontSize,
      fontPath: textbox.fontPath,
      bold: textbox.bold,
      heading: textbox.heading,
      region: textbox.region,
      fixed: textbox.region === 'aside',
      changed: !!result && (segments.some(segment => segment.op) || Object.keys(result.at).length > 0),
    };
  });
  applyJoins(paragraphs, input.joins ?? []);
  input.newParagraphs.forEach(created => {
    const afterIndex = created.afterUuid ? paragraphs.findIndex(item => item.uuid === created.afterUuid) : -1;
    const beforeIndex = created.beforeUuid ? paragraphs.findIndex(item => item.uuid === created.beforeUuid) : -1;
    // After its paragraph and any new ones already after it; else before its paragraph; else at the end.
    let index = paragraphs.length;
    if (afterIndex >= 0) {
      index = afterIndex + 1;
      while (index < paragraphs.length && paragraphs[index].uuid === null) {
        index += 1;
      }
    } else if (beforeIndex >= 0) {
      index = beforeIndex;
    }
    const neighbour = paragraphs[afterIndex >= 0 ? afterIndex : beforeIndex];
    const top = created.top ?? (afterIndex >= 0 ? neighbour.rect.bottom : neighbour?.rect.top ?? 0);
    paragraphs.splice(index, 0, {
      id: created.opId,
      uuid: null,
      segments: viewSegments(created.segments.map(segment => ({...segment, op: segment.op ?? created.opId})), input),
      gaps: [],
      rect: {left: created.left, top, right: created.left + created.width, bottom: top},
      fontSize: created.fontSize,
      fontPath: created.fontPath,
      bold: created.bold,
      heading: false,
      region: 'text',
      fixed: created.top !== undefined,
      changed: true,
    });
  });
  return paragraphs;
}

/**
 * Each join as Apply does it (`joinParagraphTexts`): the upper paragraph's text, trimmed at its
 * end (its hyphen dropped when asked), a space unless the hyphen went, then the lower paragraph's
 * text trimmed at its start; the lower paragraph is gone. The place where they meet is a gap mark
 * of the join, so a tap there opens it.
 */
function applyJoins(paragraphs: ViewParagraph[], joins: NonNullable<PageViewInput['joins']>): void {
  const holder = new Map<string, string>();
  const find = (uuid: string) => {
    let at = uuid;
    while (holder.has(at)) {
      at = holder.get(at) as string;
    }
    return at;
  };
  joins.forEach(join => {
    const upper = paragraphs.find(item => item.uuid === find(join.upperUuid));
    const lowerIndex = paragraphs.findIndex(item => item.uuid === join.lowerUuid);
    if (!upper || lowerIndex < 0) {
      return;
    }
    const lower = paragraphs[lowerIndex];
    const head = trimSegments(upper.segments, 'end');
    if (join.removeHyphen && head.length > 0) {
      const last = head[head.length - 1];
      last.text = last.text.slice(0, -1);
      if (!last.text) {
        head.pop();
      }
    }
    const tail = trimSegments(lower.segments, 'start');
    const headLength = viewText({segments: head}).length;
    const glue: ViewSegment[] = headLength > 0 && tail.length > 0 && !join.removeHyphen ? [{text: ' '}] : [];
    const shift = headLength + glue.length;
    const lowerStart = viewText(lower).length - viewText({segments: tail}).length;
    upper.segments = [...head, ...glue, ...tail];
    upper.gaps = [
      ...upper.gaps.filter(gap => gap.index <= headLength),
      {opId: join.opId, index: headLength},
      ...lower.gaps.map(gap => ({...gap, index: Math.max(0, gap.index - lowerStart) + shift})),
    ].sort((a, b) => a.index - b.index);
    upper.changed = true;
    paragraphs.splice(lowerIndex, 1);
    holder.set(join.lowerUuid, upper.uuid as string);
  });
}

/** Copies of the segments with the whitespace at one end taken off. */
function trimSegments(segments: ViewSegment[], end: 'start' | 'end'): ViewSegment[] {
  const copy = segments.map(segment => ({...segment}));
  if (end === 'end') {
    while (copy.length > 0) {
      const last = copy[copy.length - 1];
      last.text = last.text.replace(/\s+$/, '');
      if (last.text) {
        break;
      }
      copy.pop();
    }
  } else {
    while (copy.length > 0) {
      copy[0].text = copy[0].text.replace(/^\s+/, '');
      if (copy[0].text) {
        break;
      }
      copy.shift();
    }
  }
  return copy;
}

export type PlacedPage = {
  /** Each paragraph's top on the page, by id. */
  tops: Map<string, number>;
  /** How far the drawing is shrunk so everything fits the page (1 = not at all). */
  fit: number;
  /** The page height the drawing needs (at least the page's). */
  height: number;
};

/**
 * The paragraphs placed on the page: the text region's paragraphs stacked in reading order from
 * the first one's original top (the text area's top when it starts above it), a heading gap
 * before headings, else the block gap; aside and fixed paragraphs keep their place. Each keeps
 * its left and width. When the stack runs past the page bottom, `fit` shrinks the drawing so
 * nothing is cut.
 */
export function placePageView(
  paragraphs: ViewParagraph[],
  heights: Map<string, number>,
  layout: PageLayout,
  page: {width: number; height: number},
): PlacedPage {
  const tops = new Map<string, number>();
  const stacked = paragraphs.filter(paragraph => !paragraph.fixed);
  let area: Rect;
  try {
    area = textArea(page, layout);
  } catch {
    area = {left: 0, top: 0, right: page.width, bottom: page.height};
  }
  const firstTop = stacked.find(paragraph => paragraph.uuid !== null)?.rect.top ?? area.top;
  const start = Math.max(0, Math.min(firstTop, page.height));
  const boxes: StackBox[] = stacked.map(paragraph => ({
    id: paragraph.id,
    height: heights.get(paragraph.id) ?? Math.max(0, paragraph.rect.bottom - paragraph.rect.top),
    gap: paragraph.heading ? layout.headingGap : layout.blockGap,
    heading: paragraph.heading,
  }));
  // One endless page: the view lays out, it never breaks pages.
  const {places} = stackBoxes(boxes, {top: start, bottom: Number.MAX_SAFE_INTEGER}, 0);
  let bottom = page.height;
  boxes.forEach(box => {
    const top = places.get(box.id)?.top ?? start;
    tops.set(box.id, top);
    bottom = Math.max(bottom, top + box.height);
  });
  paragraphs
    .filter(paragraph => paragraph.fixed)
    .forEach(paragraph => {
      tops.set(paragraph.id, paragraph.rect.top);
      const height = heights.get(paragraph.id) ?? paragraph.rect.bottom - paragraph.rect.top;
      bottom = Math.max(bottom, paragraph.rect.top + height);
    });
  return {tops, fit: page.height / bottom, height: bottom};
}

export type MarginSign = {kind: 'decide' | 'comment' | 'image'; key: string; y: number};

/**
 * Where the margin signs go: a To decide item beside the paragraph its rect overlapped on the
 * page, at the same share of its height, else beside the nearest paragraph by y; a note beside its
 * paragraph's top, one without a paragraph at its own y.
 */
export function placeMarginSigns(
  paragraphs: ViewParagraph[],
  placed: PlacedPage,
  heights: Map<string, number>,
  toDecide: Array<{key: string; rect: Rect | null}>,
  notes: Array<{key: string; kind: 'comment' | 'image'; paragraphUuid: string | null; rect: Rect}>,
): MarginSign[] {
  const original = paragraphs.filter(paragraph => paragraph.uuid !== null);
  const drawnTop = (paragraph: ViewParagraph) => placed.tops.get(paragraph.id) ?? paragraph.rect.top;
  const drawnHeight = (paragraph: ViewParagraph) => heights.get(paragraph.id) ?? paragraph.rect.bottom - paragraph.rect.top;
  const signs: MarginSign[] = [];
  toDecide.forEach(item => {
    if (!item.rect) {
      return;
    }
    const middle = (item.rect.top + item.rect.bottom) / 2;
    const over = original.find(paragraph => middle >= paragraph.rect.top && middle <= paragraph.rect.bottom);
    if (over) {
      const share = (middle - over.rect.top) / Math.max(1, over.rect.bottom - over.rect.top);
      signs.push({kind: 'decide', key: item.key, y: drawnTop(over) + Math.min(1, Math.max(0, share)) * drawnHeight(over)});
      return;
    }
    const nearest = [...original].sort(
      (a, b) => distance(middle, a.rect) - distance(middle, b.rect),
    )[0];
    if (!nearest) {
      signs.push({kind: 'decide', key: item.key, y: middle});
      return;
    }
    signs.push({kind: 'decide', key: item.key, y: middle < nearest.rect.top ? drawnTop(nearest) : drawnTop(nearest) + drawnHeight(nearest)});
  });
  notes.forEach(note => {
    // Beside its paragraph; without one on the page, beside the paragraph nearest to it (its own
    // place is in page pixels, not in the drawn column).
    const middle = (note.rect.top + note.rect.bottom) / 2;
    const paragraph =
      (note.paragraphUuid ? original.find(item => item.uuid === note.paragraphUuid) : undefined) ??
      [...original].sort((a, b) => distance(middle, a.rect) - distance(middle, b.rect))[0];
    signs.push({kind: note.kind, key: note.key, y: paragraph ? drawnTop(paragraph) : 0});
  });
  return signs.sort((a, b) => a.y - b.y);
}

function distance(y: number, rect: Rect): number {
  return y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
}
