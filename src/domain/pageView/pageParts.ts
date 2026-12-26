/**
 * A page too long for the screen at the smallest size, in parts (technical-design-page-parts-to-decide.md
 * §3.3): as many whole rows - drawn lines of the text, To decide rows - as fit, then the next part.
 * A part is cut only between rows and starts at its first row's top, so it never begins with the
 * gap before a paragraph. The page is drawn once and each part shows a window of it. Pure; dp in
 * the column's coordinates.
 */
import {fitRows} from '../textPages';

export type FlowRow = {top: number; bottom: number};

export type PagePart = {top: number; bottom: number};

/** The parts of a column whose rows are `rows` (top to bottom), each at most `available` high. */
export function pageParts(rows: FlowRow[], available: number): PagePart[] {
  if (rows.length === 0) {
    return [{top: 0, bottom: 0}];
  }
  const ordered = [...rows].sort((a, b) => a.top - b.top);
  // The gap before a row counts only when the row before is in the same part.
  const heights = ordered.map(row => row.bottom - row.top);
  const gaps = ordered.map((row, index) => (index === 0 ? 0 : Math.max(0, row.top - ordered[index - 1].bottom)));
  return fitRows(heights, available, gaps).map(({first, count}) => ({
    top: ordered[first].top,
    bottom: Math.max(...ordered.slice(first, first + count).map(row => row.bottom)),
  }));
}

/** The part that holds `y` (the last part past the end, the first before the start). */
export function partOf(parts: PagePart[], y: number): number {
  for (let index = 0; index < parts.length; index += 1) {
    const next = parts[index + 1];
    if (!next || y < next.top) {
      return index;
    }
  }
  return 0;
}
