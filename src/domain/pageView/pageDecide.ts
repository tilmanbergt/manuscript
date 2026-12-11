/**
 * What needs a decision on a page, listed under its text (technical-design-page-parts-to-decide.md
 * §3.4): every To decide item is a row - a small line with what it is and why, under it the text it
 * waits to put in (bold, as new text is on the page; the page's placeholder while it is read) and
 * the words at its place; its sign ("6?" for numbered text, else "?") in the sign column. Apply page
 * leaves them alone. The rows go top to bottom by their place on the page, items without a place
 * last, as the panel's ‹ › steps through them. Pure.
 */
import type {PenOperationStatus} from '../markerTypes';
import {placeholder} from '../marks/kinds/common';

export type DecideInput = {
  key: string;
  kind: 'placeOpen' | 'noMark' | 'unclear' | 'noParagraph';
  summary: string;
  reason: string;
  number?: number | null;
  /** Its place on the page; null or missing: none. */
  rect?: {top: number} | null;
  /** Tagged text: its text as it reads now. */
  newText?: {status: PenOperationStatus; text: string};
  /** The words at its place. */
  words?: string;
};

export type DecideSegment = {text: string; style?: 'inserted' | 'muted'};

export type DecideRow = {key: string; head: string; segments: DecideSegment[]; sign: string};

export function signOfDecide(item: Pick<DecideInput, 'number'>): string {
  return item.number !== null && item.number !== undefined ? `${item.number}?` : '?';
}

const topOf = (item: DecideInput) => item.rect?.top ?? Number.MAX_SAFE_INTEGER;

function segmentsOf(item: DecideInput): DecideSegment[] {
  const segments: DecideSegment[] = [];
  if (item.newText) {
    const {status, text} = item.newText;
    segments.push(status === 'ready' ? {text, style: 'inserted'} : {text: placeholder('insertion', item.number ?? null, status), style: 'muted'});
  }
  const words = item.words?.trim();
  if (words && item.kind !== 'noMark') {
    const where = item.kind === 'placeOpen' ? 'for' : 'near';
    segments.push(segments.length > 0 ? {text: ` ${where} "${words}"`, style: 'muted'} : {text: `${where} "${words}"`});
  }
  return segments;
}

/** The page's To decide rows, every item, in reading order. */
export function decideRows(items: DecideInput[]): DecideRow[] {
  return items
    .map((item, index) => ({item, index}))
    .sort((a, b) => topOf(a.item) - topOf(b.item) || a.index - b.index)
    .map(({item}) => ({key: item.key, head: `${item.summary} · ${item.reason}`, segments: segmentsOf(item), sign: signOfDecide(item)}));
}

/** The keys of `decideRows` in their order (the panel's ‹ ›, the navigation). */
export function decideOrder(items: DecideInput[]): string[] {
  return decideRows(items).map(row => row.key);
}
