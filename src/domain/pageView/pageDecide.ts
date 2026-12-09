/**
 * What needs a decision on a page (technical-design-page-workspace.md §1, canvas C23): every To
 * decide item is listed under the page's text - its name and why on the left, its sign on the
 * right ("6?" for numbered text without a mark, else "?") - and Apply page leaves it alone. Only a
 * place the review is unsure of stays beside its line, with a dashed sign; a page without text has
 * no line for it, so there it is listed too (`allRows`). The rows go top to bottom by their place
 * on the page, items without a place last, as the panel's ‹ › step through them. A long list shows
 * its first rows and "n more". Pure.
 */

export type DecideInput = {
  key: string;
  kind: 'placeOpen' | 'noMark' | 'unclear' | 'noParagraph';
  summary: string;
  reason: string;
  number?: number | null;
  /** Its place on the page; null or missing: none. */
  rect?: {top: number} | null;
};

export type DecideRow = {key: string; text: string; reason: string; sign: string};

export type PageDecide = {
  /** Keys of the items shown beside their line (an unsure place). */
  inline: string[];
  /** The rows under the text, at most `max`; the last stands for the rest when there are more. */
  rows: DecideRow[];
  /** How many items the last row stands for besides itself (0: none hidden). */
  more: number;
};

export function signOfDecide(item: Pick<DecideInput, 'number'>): string {
  return item.number !== null && item.number !== undefined ? `${item.number}?` : '?';
}

const topOf = (item: DecideInput) => item.rect?.top ?? Number.MAX_SAFE_INTEGER;

export function pageDecide(items: DecideInput[], options: {max?: number; allRows?: boolean} = {}): PageDecide {
  const {max = 4, allRows = false} = options;
  const ordered = items.map((item, index) => ({item, index})).sort((a, b) => topOf(a.item) - topOf(b.item) || a.index - b.index);
  const isInline = (item: DecideInput) => !allRows && item.kind === 'placeOpen';
  const inline = ordered.filter(({item}) => isInline(item)).map(({item}) => item.key);
  const listed = ordered
    .filter(({item}) => !isInline(item))
    .map(({item}) => ({key: item.key, text: item.summary, reason: item.reason, sign: signOfDecide(item)}));
  if (listed.length <= max) {
    return {inline, rows: listed, more: 0};
  }
  return {inline, rows: listed.slice(0, max), more: listed.length - max};
}
