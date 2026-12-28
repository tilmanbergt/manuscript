import {withHeadingMark} from '../../blockTag';
import {writtenHeadingText} from '../../headingRule';
import {headingLevelOf, type HeadingLevel} from '../../headingText';
import {styleForLevel, type LevelStyle} from '../../importSettings';
import {takeoverNote} from '../../noteTitlesPlan';
import {layoutAside, layoutNote, shiftedPage, type NoteRebuild, type PageFrame, type Placement} from '../../outlineLayout';
import type {OutlineBlock} from '../../outlineModel';
import type {PlannedOrder} from '../../outlinePlan';
import {startsPage, textArea} from '../../pageLayout';
import {plural} from '../../plural';
import {strayNote} from '../../strayMarks';
import type {Rect, TextboxData} from '../../textboxModel';
import {editOn, withStaleTitles, type NoteEdit} from '../edit';
import {ASIDE_DIVIDER_KEY, asideDividerBlock, asideDividerInsert} from './asideDivider';
import {checkPages, HANDWRITING_IN_THE_WAY, looseHandwriting, type PlanContext, type RebuildBlocker} from './pageCheck';

/**
 * The Outline's planned changes (technical-design-manuscript.md §5.4–§5.5,
 * technical-design-outline-sections.md §3): which pages a rebuild touches and what is in the way
 * (`checkRebuild`), then the edit of the note (`outlineEdit`): headings changed (text and level),
 * textboxes moved, set aside and deleted. A changed heading is written with its #s and gets the
 * import's style for its level; if that makes it taller, its page is laid out again from there. A
 * textbox that stays on its page only gets a new place (it keeps its number and tag); one that goes
 * to another page is written there again with its style and tag, then removed from where it was. Pure.
 */

export type RebuildCheck = {
  layout: NoteRebuild | null;
  /**
   * Headings written anew: a new text or level, or their `#`s added on a page that is rewritten anyway. Their
   * new text, style and size (at their old place).
   */
  headings: Map<string, HeadingEdit>;
  aside: Map<string, Placement>;
  /** Where a new aside divider goes (after the inserted pages), or null. */
  divider: Placement | null;
  /** Every page the changes touch: rebuilt, or losing a set-aside or deleted block (as the note is now). */
  pages: number[];
  frame: PageFrame;
  blockers: RebuildBlocker[];
  /** NOTE titles of others the apply takes over (technical-design-note-title-takeover.md §4). */
  takeover: number;
  /** Small stray marks on the pages laid out again: they stay where they are (`strayMarks.ts`). */
  stray: number;
};

/** A heading (or a former one) as it will be: its text, its level's style, its new rect. */
export type HeadingEdit = {text: string; style: LevelStyle; rect: Rect};

/** Below this, a new height is the same height (measuring isn't exact to the pixel). */
const GROWN_PX = 4;

/** Whether an edit makes its textbox taller, so its page has to be laid out again. */
function grows(block: OutlineBlock, edit: HeadingEdit): boolean {
  return edit.rect.bottom - block.rect.bottom > GROWN_PX;
}

/** A block with its new text in its level's whole style (the text font included), measured in it. */
async function headingEdit({settings, measureHeight}: PlanContext, block: OutlineBlock, text: string, level: number): Promise<HeadingEdit> {
  const style = styleForLevel(settings.import.structure, level);
  const height = await measureHeight(text, block.rect.right - block.rect.left, style.fontSize, style.fontPath, undefined);
  return {text, style, rect: {...block.rect, bottom: block.rect.top + Math.ceil(height)}};
}

/** The headings the plan changes: a new text, a new level or both. */
async function plannedEdits(context: PlanContext, blocks: OutlineBlock[], planned: PlannedOrder): Promise<Map<string, HeadingEdit>> {
  const edits = new Map<string, HeadingEdit>();
  const after = new Map(planned.order.map(block => [block.key, block]));
  for (const block of blocks) {
    const planning = after.get(block.key);
    if (planning && (planned.levels.has(block.key) || planned.texts.has(block.key))) {
      // A thinking page's title looks like a `#` heading.
      edits.set(block.key, await headingEdit(context, block, planning.text, block.kind === 'aside' ? 1 : planning.level ?? 0));
    }
  }
  return edits;
}

/**
 * Headings without `#`s on the pages the plan writes anyway get them now. One that would grow is
 * left alone on a page that isn't laid out again (`rebuilt`): the user asked for no change there.
 */
async function missingHashes(
  context: PlanContext,
  order: OutlineBlock[],
  edits: Map<string, HeadingEdit>,
  pages: Set<number>,
  rebuilt: Set<number>,
): Promise<Map<string, HeadingEdit>> {
  const added = new Map<string, HeadingEdit>();
  for (const block of order) {
    const plain = block.kind === 'heading' && !block.aside && !block.placeholder && headingLevelOf(block.text) === 0;
    if (!plain || edits.has(block.key) || !pages.has(block.page)) {
      continue;
    }
    const edit = await headingEdit(context, block, writtenHeadingText(block.text, block.level as HeadingLevel), block.level as number);
    if (rebuilt.has(block.page) || !grows(block, edit)) {
      added.set(block.key, edit);
    }
  }
  return added;
}

/** Which pages the changes touch, how they are laid out, and what stands in the way there. */
export async function checkRebuild(
  context: PlanContext,
  blocks: OutlineBlock[],
  planned: PlannedOrder,
): Promise<RebuildCheck> {
  const pageCount = context.pages.size;
  const area = pageArea(context, blocks);
  const frame: PageFrame = {top: area.top, bottom: area.bottom};
  const layoutSettings = context.settings.layout;
  const edits = await plannedEdits(context, blocks, planned);
  // Whether a block starts a page, and is a heading kept with the block after it, goes by its planned level.
  const layoutBlocks = blocks.map(block => {
    const level = planned.levels.get(block.key)?.to ?? block.level;
    const kind = block.kind === 'file' || block.kind === 'aside' ? block.kind : level ? 'heading' : 'paragraph';
    return {
      ...block,
      startsPage: startsPage({kind, level: level ?? null}, layoutSettings),
      heading: kind === 'heading' || kind === 'file',
    };
  });
  // Set aside before the divider existed: the divider gets a page of its own before the area.
  const legacy = blocks.some(block => block.aside) && !blocks.some(block => block.kind === 'aside');
  const planAside = planned.order.findIndex(block => block.aside);
  const layOut = (headings: Map<string, HeadingEdit>) =>
    layoutNote(
      layoutBlocks,
      planned.order.map(block => block.key),
      planAside >= 0 ? planAside : planned.order.length,
      frame,
      pageCount,
      // A heading that grows lays its page out again; one that shrinks keeps its place, and so does
      // one in the aside area: thinking pages are the user's to arrange.
      new Map(
        blocks.flatMap(block => {
          const edit = headings.get(block.key);
          return edit && !block.aside && grows(block, edit) ? [[block.key, edit.rect.bottom - edit.rect.top] as const] : [];
        }),
      ),
      legacy,
    );
  const removedPages = [...planned.aside, ...planned.deleted].map(
    block => block.page,
  );
  const editPages = blocks.filter(block => edits.has(block.key)).map(block => block.page);
  const planOnly = layOut(edits);
  const added = await missingHashes(
    context,
    planned.order,
    edits,
    new Set([...(planOnly?.pages ?? []), ...removedPages, ...editPages]),
    new Set(planOnly?.pages ?? []),
  );
  const headings = new Map([...edits, ...added]);
  const layout = added.size > 0 ? layOut(headings) : planOnly;
  const rebuilt = new Set([...(layout?.pages ?? []), ...removedPages]);
  const pages = [...new Set([...rebuilt, ...editPages])].sort((a, b) => a - b);
  const lastPage = pageCount - 1 + (layout?.insertCount ?? 0) + (layout?.appendCount ?? 0);
  // The first set aside of a note without aside area starts it with the divider.
  const newDivider = planned.aside.length > 0 && !blocks.some(block => block.aside);
  const dividerBlock = newDivider || layout?.dividerPage != null ? await asideDividerBlock(context, area) : null;
  const aside = layoutAside([...(newDivider && dividerBlock ? [dividerBlock] : []), ...planned.aside], frame, lastPage);
  const dividerHeight = dividerBlock ? dividerBlock.rect.bottom - dividerBlock.rect.top : 0;
  const divider: Placement | null = newDivider
    ? aside.get(ASIDE_DIVIDER_KEY) ?? null
    : dividerBlock && layout?.dividerPage != null
    ? {page: layout.dividerPage, rect: {...dividerBlock.rect, top: frame.top, bottom: frame.top + dividerHeight}}
    : null;
  aside.delete(ASIDE_DIVIDER_KEY);

  const blockers: RebuildBlocker[] = [];
  if (legacy && layout?.dividerPage == null && (layout || planned.aside.length > 0)) {
    const first = blocks.find(block => block.aside);
    blockers.push({
      page: first?.page ?? 0,
      kind: 'plan',
      reason: 'set-aside text shares this page with the text: move it to a page of its own with the lasso first',
    });
  }
  let stray = 0;
  const {blockers: inTheWay, takeover} = checkPages(context, pages, (page, elements) => {
    // A page whose headings only change in place keeps everything where it is.
    if (!rebuilt.has(page)) {
      return null;
    }
    const loose = looseHandwriting(elements);
    stray += loose.stray;
    return loose.inTheWay ? {page, kind: 'handwriting', reason: HANDWRITING_IN_THE_WAY} : null;
  });
  blockers.push(...inTheWay);
  return {layout, headings, aside, divider, pages, frame, blockers, takeover, stray};
}

/**
 * The area textboxes are stacked in: the page layout's text area (technical-design-settings-layout-files.md
 * §1). Without the page size, from the textboxes' extent.
 */
function pageArea({pageSize, settings}: PlanContext, blocks: OutlineBlock[]): Rect {
  if (pageSize) {
    return textArea(pageSize, settings.layout);
  }
  return {
    left: Math.max(0, Math.min(...blocks.map(block => block.rect.left))),
    right: Math.max(...blocks.map(block => block.rect.right)),
    top: Math.max(0, Math.min(...blocks.map(block => block.rect.top))),
    bottom: Math.max(...blocks.map(block => block.rect.bottom)),
  };
}

/** A heading's textbox as its edit wants it: text, size, weight and place. */
function headingBox({text, style, rect}: HeadingEdit): Partial<TextboxData> {
  return {textContentFull: text, fontSize: style.fontSize, textBold: style.bold ? 1 : 0, fontPath: style.fontPath, textRect: rect};
}

/** The edit that makes the planned changes, as checked. */
export function outlineEdit(
  {pages, settings}: PlanContext,
  blocks: OutlineBlock[],
  planned: PlannedOrder,
  check: RebuildCheck,
  now: Date,
): NoteEdit {
  if (check.blockers.length > 0) {
    throw new Error('Something on these pages is in the way of the changes.');
  }
  const placements = new Map([...(check.layout?.placements ?? []), ...check.aside]);
  const removed = new Set(planned.deleted.map(block => block.key));
  const changed = blocks.filter(
    block => placements.has(block.key) || removed.has(block.key) || check.headings.has(block.key),
  );
  // Pages before the aside area first (text that grew, a divider of its own), then at the end.
  const shift = {insertAt: check.layout?.insertAt ?? pages.size, insertCount: check.layout?.insertCount ?? 0};
  const count = pages.size + shift.insertCount;
  const append = Math.max(
    check.layout?.appendCount ?? 0,
    ...[...check.aside.values(), ...(check.divider ? [check.divider] : [])].map(place => place.page + 1 - count),
    0,
  );
  const edit = editOn(pages, check.pages, now);
  const written = new Set<number>();
  const add = (page: number, insert: Parameters<typeof edit.add>[1]) => {
    written.add(page);
    edit.add(page, insert);
  };
  if (check.divider) {
    add(check.divider.page, asideDividerInsert(settings, check.divider, now));
  }
  for (const block of changed) {
    if (removed.has(block.key)) {
      edit.remove(block);
      continue;
    }
    const heading = check.headings.get(block.key);
    const place = placements.get(block.key);
    const {element, textBox, userData: tag, style} = edit.textbox(block);
    // The text says what a heading is: it needs no mark, not even one for a title taken over.
    const userData = heading ? withHeadingMark(element.userData, false, now) ?? element.userData : tag;
    const box = heading ? headingBox(heading) : {};
    // A textbox that stays on its page only gets its new place; one that goes is written there again.
    if (!place || place.page === shiftedPage(shift, block.page)) {
      edit.update(block, {userData, textBox: place ? {...box, textRect: place.rect} : box});
      continue;
    }
    edit.remove(block);
    add(place.page, {
      text: heading?.text ?? textBox.textContentFull ?? '',
      rect: place.rect,
      userData,
      style: heading
        ? {...style, fontSize: heading.style.fontSize, textBold: heading.style.bold ? 1 : 0, fontPath: heading.style.fontPath ?? null}
        : style,
    });
  }
  return withStaleTitles(
    edit.finish({
      reason: 'changing the order of textboxes',
      insert: {at: shift.insertAt, count: shift.insertCount},
      append,
      // Titles over linked files' names follow their dividers (technical-design-linked-files.md §4).
      own: {pages: [...check.pages.map(page => shiftedPage(shift, page)), ...written], link: null},
    }),
    pages,
    blocks.filter(block => check.headings.has(block.key)),
    {titleLevels: settings.outline.titleLevels, defaultLevel: settings.outline.defaultHeadingLevel},
  );
}

/** What the changes were, for the message. `takenOver`: NOTE titles of others. */
export function outlineMessage(planned: PlannedOrder, check: RebuildCheck, takenOver: number): string {
  const moves = [...planned.marks.values()].filter(mark => mark === 'moved').length;
  const counts = [
    planned.texts.size > 0 ? `${plural(planned.texts.size, 'heading')} renamed` : null,
    planned.levels.size > 0 ? `${plural(planned.levels.size, 'heading level')} changed` : null,
    moves > 0 ? `${plural(moves, 'block')} moved` : null,
    planned.aside.length > 0 ? `${planned.aside.length} set aside` : null,
    planned.deleted.length > 0 ? `${planned.deleted.length} deleted` : null,
    check.divider ? '“Set aside” started' : null,
    takeoverNote(takenOver),
    strayNote(check.stray),
  ].filter(Boolean);
  return `${counts.join(', ')} on ${plural(check.pages.length, 'page')}.`;
}
