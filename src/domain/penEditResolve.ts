import {boundsOfPoints} from './geometry';
import {buildRecognizeRect, isSupportedEditMarkerElement} from './markerStrokes';
import {matchByRects, rectShift} from './penEditMatching';
import {badgeAnchor, tagId, type PenEditEntry} from './penEditModel';
import {occurrenceItems, type TaggedItem} from './penEditOccurrence';
import {parsePenEditUserData} from './penEditTags';
import type {PageElementData, Rect} from './textboxModel';

/**
 * Finding a pen edit's parts on a page: on elements just read from NOTE or on a page of the note in
 * memory, which keeps an element's rect in place of what NOTE recognized (`drawnRect`). Pure.
 */

export type PenPageElement = PageElementData & {recognizeResult?: unknown; drawnRect?: Rect | null};

/** An element's rect: the host's recognize rect, or a straight line's or polygon's points. */
export function drawnRectOf(element: Pick<PenPageElement, 'drawnRect' | 'recognizeResult' | 'geometry'>): Rect | null {
  return element.drawnRect !== undefined
    ? element.drawnRect
    : buildRecognizeRect(element.recognizeResult) ?? boundsOfPoints(element.geometry?.points ?? []);
}

/** A pen edit as found on the page now. */
export type ResolvedPenEdit<E> = {
  badge: E | null;
  /** The badges and numbers of this entry. */
  decorations: E[];
  strokes: E[];
  strike: E | null;
  /** The strike and its verticals, when they carry the tag. */
  markElements: E[];
  /** The brackets and sign around text in brackets: they go with the handwriting. */
  frameElements: E[];
  shift: {dx: number; dy: number};
};

/**
 * Finds an entry's parts among `elements`: by their `userData` first, by place as a fallback (the
 * snippet's strokes shifted like its badge; the strike where it was).
 */
export function resolvePenEdit<E extends PenPageElement>(
  entry: PenEditEntry,
  elements: E[],
): ResolvedPenEdit<E> {
  let badge: E | null = null;
  const decorations: E[] = [];
  const taggedStrokes: E[] = [];
  const markElements: E[] = [];
  const frameElements: E[] = [];
  const untagged: Array<{element: E; rect: Rect | null}> = [];
  const tagged: Array<TaggedItem<E>> = [];
  for (const element of elements) {
    const tag = parsePenEditUserData(element.userData);
    if (!tag) {
      if (isSupportedEditMarkerElement(element)) {
        untagged.push({element, rect: drawnRectOf(element)});
      }
      continue;
    }
    tagged.push({item: element, tagId: tag.id, role: tag.role, rect: taggedRect(element)});
  }
  // Only this occurrence's elements: a copy on the same page carries the same tag
  // (technical-design-copies-and-insert-here.md §1.5).
  for (const element of occurrenceItems(tagged, tagId(entry), badgeAnchor(entry))) {
    const role = parsePenEditUserData(element.userData)?.role;
    if (role === 'snippet') {
      badge = element;
      decorations.push(element);
    } else if (role === 'stroke') {
      taggedStrokes.push(element);
    } else if (role === 'mark') {
      markElements.push(element);
    } else if (role === 'frame') {
      frameElements.push(element);
    } else {
      decorations.push(element);
    }
  }
  const shift = rectShift(entry.iconRect, badge ? drawnRectOf(badge) : null);
  const strokes =
    taggedStrokes.length > 0
      ? taggedStrokes
      : matchByRects(entry.strokeRects, untagged, shift).map(
          item => item.element,
        );
  let strike: E | null = null;
  if (entry.mark) {
    const strikeRect =
      entry.mark.kind === 'replace'
        ? entry.mark.strikeRect
        : entry.mark.caretRect;
    const candidates =
      markElements.length > 0
        ? markElements.map(element => ({element, rect: drawnRectOf(element)}))
        : untagged;
    strike = matchByRects([strikeRect], candidates, shift)[0]?.element ?? null;
    if (!strike && markElements.length > 0) {
      // Tagged but moved: the widest tagged stroke is the strike.
      strike = [...markElements].sort(
        (a, b) => width(drawnRectOf(b)) - width(drawnRectOf(a)),
      )[0];
    }
  }
  return {badge, decorations, strokes, strike, markElements, frameElements, shift};
}

/** A tagged element's rect: its own, or a number's textbox. */
function taggedRect(element: PenPageElement): Rect | null {
  return drawnRectOf(element) ?? (element.textBox?.textRect ? {...element.textBox.textRect} : null);
}

function width(rect: Rect | null): number {
  return rect ? rect.right - rect.left : 0;
}

/** The element numbers to remove for applied pen edits: their strokes, badges and numbers. */
export function penEditElementNums<E extends PenPageElement>(
  ids: string[],
  entries: PenEditEntry[],
  pageElements: E[],
  options: {handwriting: boolean; replaceMark: boolean} = {
    handwriting: true,
    replaceMark: false,
  },
): number[] {
  const counts = new Map<number, number>();
  pageElements.forEach(element =>
    counts.set(element.numInPage, (counts.get(element.numInPage) ?? 0) + 1),
  );
  const nums: number[] = [];
  for (const entry of entries.filter(item => ids.includes(item.id))) {
    const resolved = resolvePenEdit(entry, pageElements);
    // A caret always goes with its insertion. A replace mark goes as a consumed marker when
    // applying; when dropping (`replaceMark`) it goes here, or it would read as a delete later.
    const marks =
      entry.mark?.kind === 'caret' || options.replaceMark
        ? [
            ...resolved.markElements,
            ...(resolved.strike ? [resolved.strike] : []),
          ]
        : [];
    for (const element of [
      ...resolved.decorations,
      ...(options.handwriting ? [...resolved.strokes, ...resolved.frameElements] : []),
      ...marks,
    ]) {
      // Kept GTD's rule: remove by number only when the number is unique on the page.
      if (counts.get(element.numInPage) === 1) {
        nums.push(element.numInPage);
      }
    }
  }
  return [...new Set(nums)];
}
