import type {Element} from 'sn-plugin-lib';
import {planTakeover} from '../domain/noteTitlesPlan';
import {isPenEditDecoration, isPenEditElement} from '../domain/penEditTags';
import {plural} from '../domain/plural';
import {isOwnLink} from '../domain/thinkingLinks';
import {strayStrokes} from '../domain/strayMarks';
import {isNormalTextElement} from '../domain/textboxEditPlan';
import {ELEMENT_TYPE_STROKE, ELEMENT_TYPE_TITLE, type PageElementData, type Rect} from '../domain/textboxModel';
import {elementRect} from '../supernote/elementRect';
import {readPageElements} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';

/**
 * What stands in the way of rewriting pages (the Outline plan and Clean up layout,
 * technical-design-consolidation-package-3.md §3.2): pages the Review hasn't read, edits waiting,
 * and whatever the caller asks of each page it reads. Every page is read once and given back.
 */

/** What the Review knows about the pages, for the check. */
export type ReviewPages = {
  /** Edits waiting, per page read. */
  pendingByPage: Map<number, number>;
  /** Pages the Review hasn't read yet. */
  unread: number[];
};

export type RebuildBlocker = {
  page: number;
  reason: string;
  kind: 'edits' | 'unread' | 'handwriting' | 'plan';
};

/**
 * What would stay where it is while the text moves: strokes, shapes and pictures outside textboxes
 * are in the way (`inTheWay`), except small stray marks (`stray`, their number; `strayMarks.ts`). Only
 * an untagged stroke whose place is known can be stray.
 */
export function looseHandwriting(elements: Element[]): {inTheWay: boolean; stray: number} {
  const loose = elements.filter(
    element =>
      !isNormalTextElement(element) &&
      !isPenEditDecoration(element) &&
      element.type !== ELEMENT_TYPE_TITLE &&
      !isOwnLink(element as unknown as PageElementData),
  );
  const strokes = loose.flatMap(element => {
    const rect = element.type === ELEMENT_TYPE_STROKE && !isPenEditElement(element) ? elementRect(element) : null;
    return rect ? [rect] : [];
  });
  const stray = strayStrokes(
    strokes,
    elements.filter(isNormalTextElement).map(element => element.textBox.textRect as Rect),
  ).size;
  return {inTheWay: stray < loose.length, stray};
}

export const HANDWRITING_IN_THE_WAY =
  'handwriting outside textboxes would stay where it is while the text moves: lasso it into a textbox, move it off the page, or erase it';

/**
 * Reads each page the rewrite touches and lists what is in the way. An unread page is not read
 * (its edits are unknown); a page with edits waiting is read all the same. `onPage` asks its own
 * question of each page read and may return a blocker. Also counts the NOTE titles of others the
 * rewrite would take over (technical-design-note-title-takeover.md §4).
 */
export async function readTouchedPages(
  notePath: string,
  pages: number[],
  review: ReviewPages,
  onPage: (page: number, elements: Element[]) => RebuildBlocker | null,
): Promise<{blockers: RebuildBlocker[]; takeover: number}> {
  const blockers: RebuildBlocker[] = [];
  let takeover = 0;
  for (const page of pages) {
    if (review.unread.includes(page)) {
      blockers.push({page, kind: 'unread', reason: 'not read in the Review yet: read it first, so no edits are lost'});
      continue;
    }
    const pending = review.pendingByPage.get(page) ?? 0;
    if (pending > 0) {
      blockers.push({page, kind: 'edits', reason: `${plural(pending, 'edit')} waiting: apply or drop them first`});
    }
    const elements = await readPageElements(notePath, page);
    try {
      takeover += planTakeover(elements as unknown as PageElementData[], new Date()).titles.length;
      const blocker = onPage(page, elements);
      if (blocker) {
        blockers.push(blocker);
      }
    } finally {
      await recycleElements(elements);
    }
  }
  return {blockers, takeover};
}
