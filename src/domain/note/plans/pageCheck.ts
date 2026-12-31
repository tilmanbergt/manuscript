/**
 * What stands in the way of laying pages out again (the Outline's changes and Clean up layout,
 * technical-design-consolidation-package-3.md §3.2): pages the Review hasn't read, edits waiting,
 * and whatever the planner asks of each page. Answered from the note in memory. Pure.
 */
import {rectsOverlap} from '../../geometry';
import {planTakeover} from '../../noteTitlesPlan';
import {textArea} from '../../pageLayout';
import type {MeasureTextboxHeight} from '../../paginationCore';
import {isPenEditDecoration, isPenEditElement} from '../../penEditTags';
import {plural} from '../../plural';
import type {PluginSettings} from '../../settingsModel';
import {strayStrokes} from '../../strayMarks';
import {isNormalTextElement} from '../../textboxEditPlan';
import {ELEMENT_TYPE_STROKE, ELEMENT_TYPE_TITLE, type Rect} from '../../textboxModel';
import {isOwnLink, statedRect} from '../../thinkingLinks';
import type {NotePages} from '../edit';
import type {NoteElement, NotePage} from '../model';

/** What the Review knows about the pages. */
export type ReviewPages = {
  /** Edits waiting, per page read. */
  pendingByPage: Map<number, number>;
  /** Pages the Review hasn't read yet. */
  unread: number[];
};

/** What a planner works with: the whole note in memory and how texts are measured. */
export type PlanContext = {
  pages: NotePages;
  /** Null when NOTE doesn't say. */
  pageSize: {width: number; height: number} | null;
  settings: PluginSettings;
  measureHeight: MeasureTextboxHeight;
};

export type RebuildBlocker = {
  page: number;
  reason: string;
  kind: 'edits' | 'unread' | 'handwriting' | 'plan';
};

/**
 * What would stay where it is while the text moves: strokes, shapes and pictures outside textboxes
 * are in the way (`inTheWay`), except small stray marks (`stray`, their number; `strayMarks.ts`). Only
 * an untagged stroke whose place is known can be stray. `within`: only what reaches into this part of the page counts.
 */
export function looseHandwriting(elements: NotePage, within?: Rect): {inTheWay: boolean; stray: number} {
  const loose = elements.filter(
    element =>
      !isNormalTextElement(element) &&
      !isPenEditDecoration(element) &&
      element.type !== ELEMENT_TYPE_TITLE &&
      !isOwnLink(element),
  );
  const strokes = loose.filter(element => element.type === ELEMENT_TYPE_STROKE && !isPenEditElement(element) && element.drawnRect);
  const stray = strayStrokes(
    strokes.map(element => element.drawnRect as Rect),
    elements.filter(isNormalTextElement).map(element => element.textBox.textRect),
  );
  const strays = new Set(strokes.filter((_, index) => stray.has(index)));
  const reaches = (element: NoteElement) => {
    const rect = statedRect(element) ?? element.drawnRect;
    return !within || !rect || rectsOverlap(rect, within);
  };
  return {inTheWay: loose.some(element => !strays.has(element) && reaches(element)), stray: stray.size};
}

/** The part of a page text is placed in; throws when NOTE doesn't say how big the page is. */
export function textAreaOf({pageSize, settings}: PlanContext): Rect {
  if (!pageSize) {
    throw new Error('Could not read the current page size.');
  }
  return textArea(pageSize, settings.layout);
}

export const HANDWRITING_IN_THE_WAY =
  'handwriting outside textboxes would stay where it is while the text moves: lasso it into a textbox, move it off the page, or erase it';

/**
 * Lists what is in the way on the pages a change touches: `onPage` asks the planner's question of each
 * and may return a blocker. Also counts the NOTE titles of others the change would take over
 * (technical-design-note-title-takeover.md §4).
 */
export function checkPages(
  {pages}: PlanContext,
  touched: number[],
  onPage: (page: number, elements: NotePage) => RebuildBlocker | null,
): {blockers: RebuildBlocker[]; takeover: number} {
  const blockers: RebuildBlocker[] = [];
  let takeover = 0;
  for (const page of touched) {
    const elements = pages.get(page) ?? [];
    takeover += planTakeover(elements, new Date()).titles.length;
    const blocker = onPage(page, elements);
    if (blocker) {
      blockers.push(blocker);
    }
  }
  return {blockers, takeover};
}

/**
 * A check with what the Review knows of its pages: edits waiting there are in the way. Of a page it
 * hasn't read the edits are unknown, so that comes before anything else there. Kept apart from the
 * check itself, which stays true while the Review reads on.
 */
export function withReview<Check extends {pages: number[]; blockers: RebuildBlocker[]}>(check: Check, {pendingByPage, unread}: ReviewPages): Check {
  const ofPages = check.pages.flatMap((page): RebuildBlocker[] => {
    if (unread.includes(page)) {
      return [{page, kind: 'unread', reason: 'not read in the Review yet: read it first, so no edits are lost'}];
    }
    const pending = pendingByPage.get(page) ?? 0;
    const waiting: RebuildBlocker[] =
      pending > 0 ? [{page, kind: 'edits', reason: `${plural(pending, 'edit')} waiting: apply or drop them first`}] : [];
    return [...waiting, ...check.blockers.filter(blocker => blocker.page === page && blocker.kind !== 'plan')];
  });
  return {...check, blockers: [...check.blockers.filter(blocker => blocker.kind === 'plan'), ...ofPages]};
}
