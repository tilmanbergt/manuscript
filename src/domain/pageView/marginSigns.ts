/**
 * The page view's margin signs (technical-design-page-review.md §17): one sign per change, a
 * circle with the pen edit's number for tagged text, else a small shape of the mark; at most three
 * per line and "+n"; and the words underlined beside a change that only removes text. Pure.
 */
import type {RecognizedEditOperation} from '../markerTypes';
import type {ViewSegment} from './pageViewModel';

export type SignShape = 'strike' | 'slash' | 'caretCross' | 'caretDot' | 'arc' | 'arcs' | 'swap' | 'step';

export type MarginSign = {type: 'number'; label: string} | {type: 'shape'; shape: SignShape};

/** The side of the square a shape is drawn in. */
export const SIGN_UNITS = 22;

/** Signs shown beside one line before "+n". */
export const MAX_LINE_SIGNS = 3;

type SignSource = Pick<RecognizedEditOperation, 'kind' | 'penEditId' | 'penEditNumber' | 'penEditHere' | 'letter'>;

export function marginSignOf(operation: SignSource): MarginSign {
  if (operation.penEditId !== undefined || operation.kind === 'insert') {
    const number = operation.penEditNumber;
    const label = number !== null && number !== undefined ? String(number) : operation.penEditHere ? '•' : '?';
    return {type: 'number', label};
  }
  switch (operation.kind) {
    case 'space':
      return {type: 'shape', shape: 'caretCross'};
    case 'punct':
      return {type: 'shape', shape: 'caretDot'};
    case 'closeUp':
      return {type: 'shape', shape: 'arc'};
    case 'join':
      return {type: 'shape', shape: 'arcs'};
    case 'swap':
      return {type: 'shape', shape: 'swap'};
    case 'split':
      return {type: 'shape', shape: 'step'};
    case 'replace':
      return {type: 'number', label: '?'};
    default:
      return {type: 'shape', shape: operation.letter ? 'slash' : 'strike'};
  }
}

export type SignDrawing = {lines: number[][]; dots: Array<{x: number; y: number; r: number}>};

function curve(from: [number, number], control: [number, number], to: [number, number], steps = 6): number[] {
  const points: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    points.push(u * u * from[0] + 2 * u * t * control[0] + t * t * to[0], u * u * from[1] + 2 * u * t * control[1] + t * t * to[1]);
  }
  return points;
}

/** A shape as polylines (flat x,y lists) and dots, in a SIGN_UNITS square. */
export function signStrokes(shape: SignShape): SignDrawing {
  const caret = [5, 16, 11, 5, 17, 16];
  switch (shape) {
    case 'strike':
      return {lines: [[3, 11, 19, 11]], dots: []};
    case 'slash':
      return {lines: [[8, 18, 14, 4]], dots: []};
    case 'caretCross':
      return {lines: [caret, [8.5, 15, 13.5, 20], [8.5, 20, 13.5, 15]], dots: []};
    case 'caretDot':
      return {lines: [caret], dots: [{x: 11, y: 13.5, r: 2.2}]};
    case 'arc':
      return {lines: [curve([4, 8], [11, 19], [18, 8])], dots: []};
    case 'arcs':
      return {lines: [curve([2, 5], [6, 12], [10, 5], 4), curve([12, 15], [16, 22], [20, 15], 4)], dots: []};
    case 'swap':
      return {lines: [[3, 15, 3, 8, 11, 8, 11, 15, 19, 15, 19, 8]], dots: []};
    case 'step':
      return {lines: [[2, 15, 9, 15, 9, 6, 20, 6]], dots: []};
  }
}

/** The signs beside one line: the first `max` changes, and the ones "+n" stands for. */
export function lineSigns(opIds: string[], max = MAX_LINE_SIGNS): {shown: string[]; hidden: string[]} {
  return opIds.length <= max ? {shown: opIds, hidden: []} : {shown: opIds.slice(0, max), hidden: opIds.slice(max)};
}

export type TextRange = {start: number; end: number};

const SPACE = /\s/;

/**
 * The words beside a removal at `index` in `text`: the word ending at or before it and the word
 * starting at or after it; one word when the place is inside a word.
 */
export function gapUnderlines(text: string, index: number): TextRange[] {
  const at = Math.max(0, Math.min(text.length, index));
  let leftEnd = at;
  while (leftEnd > 0 && SPACE.test(text[leftEnd - 1])) {
    leftEnd -= 1;
  }
  let leftStart = leftEnd;
  while (leftStart > 0 && !SPACE.test(text[leftStart - 1])) {
    leftStart -= 1;
  }
  let rightStart = at;
  while (rightStart < text.length && SPACE.test(text[rightStart])) {
    rightStart += 1;
  }
  let rightEnd = rightStart;
  while (rightEnd < text.length && !SPACE.test(text[rightEnd])) {
    rightEnd += 1;
  }
  const inside = at > 0 && at < text.length && !SPACE.test(text[at - 1]) && !SPACE.test(text[at]);
  if (inside) {
    return [{start: leftStart, end: rightEnd}];
  }
  const ranges: TextRange[] = [];
  if (leftEnd > leftStart) {
    ranges.push({start: leftStart, end: leftEnd});
  }
  if (rightEnd > rightStart) {
    ranges.push({start: rightStart, end: rightEnd});
  }
  return ranges;
}

export type DrawnSegment = ViewSegment & {underline?: boolean};

/**
 * `segments` (a piece of the text starting at `offset`) cut where `ranges` begin and end, the
 * pieces inside a range marked as underlined.
 */
export function underlineSegments(segments: ViewSegment[], ranges: TextRange[], offset = 0): DrawnSegment[] {
  if (ranges.length === 0) {
    return segments;
  }
  const cuts = new Set<number>();
  ranges.forEach(range => {
    cuts.add(range.start);
    cuts.add(range.end);
  });
  const inside = (position: number) => ranges.some(range => position >= range.start && position < range.end);
  const result: DrawnSegment[] = [];
  let position = offset;
  segments.forEach(segment => {
    const end = position + segment.text.length;
    const points = [position, ...[...cuts].filter(cut => cut > position && cut < end).sort((a, b) => a - b), end];
    for (let i = 0; i + 1 < points.length; i += 1) {
      const text = segment.text.slice(points[i] - position, points[i + 1] - position);
      if (text.length > 0) {
        result.push(inside(points[i]) ? {...segment, text, underline: true} : {...segment, text});
      }
    }
    position = end;
  });
  return result;
}
