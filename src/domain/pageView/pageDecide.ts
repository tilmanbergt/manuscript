/**
 * What needs a decision on a page (technical-design-page-workspace.md §1, canvas C23): every To
 * decide item is listed under the page's text - its name and why on the left, its sign on the
 * right ("6?" for numbered text without a mark, else "?") - and Apply page leaves it alone. Only a
 * place the review is unsure of stays beside its line, with a dashed sign. A long list shows its
 * first rows and "n more". Pure.
 */

export type DecideInput = {key: string; kind: 'placeOpen' | 'noMark' | 'unclear' | 'noParagraph'; summary: string; reason: string; number?: number | null};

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

export function pageDecide(items: DecideInput[], max = 4): PageDecide {
  const inline = items.filter(item => item.kind === 'placeOpen').map(item => item.key);
  const listed = items
    .filter(item => item.kind !== 'placeOpen')
    .map(item => ({key: item.key, text: item.summary, reason: item.reason, sign: signOfDecide(item)}));
  if (listed.length <= max) {
    return {inline, rows: listed, more: 0};
  }
  return {inline, rows: listed.slice(0, max), more: listed.length - max};
}
