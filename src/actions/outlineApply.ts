import type {Element} from 'sn-plugin-lib';
import {withHeadingMark} from '../domain/blockTag';
import {writtenHeadingText} from '../domain/headingRule';
import {headingLevelOf, type HeadingLevel} from '../domain/headingText';
import {styleForLevel, type LevelStyle} from '../domain/importSettings';
import {layoutAside, layoutNote, type NoteRebuild, type PageFrame, type Placement} from '../domain/outlineLayout';
import type {OutlineBlock} from '../domain/outlineModel';
import type {PlannedOrder} from '../domain/outlinePlan';
import {startsPage, textArea} from '../domain/pageLayout';
import {plural} from '../domain/plural';
import {takeoverNote} from '../domain/noteTitlesPlan';
import {strayNote} from '../domain/strayMarks';
import type {Rect, TextboxData} from '../domain/textboxModel';
import {getSettings} from '../storage/settingsFile';
import {readPageSizeForDiagnostics} from '../supernote/noteElements';
import {textboxStyle, type StyledTextboxInsert} from '../domain/textboxInsert';
import {estimateTextboxHeight} from '../supernote/textboxMetrics';
import {ASIDE_DIVIDER_KEY, asideDividerBlock, asideDividerInsert} from './asideArea';
import {rewritePages, type TextElement} from './pageRewrite';
import {HANDWRITING_IN_THE_WAY, looseHandwriting, readTouchedPages, type RebuildBlocker, type ReviewPages} from './rewriteCheck';

/**
 * Applying the Outline's planned changes (technical-design-manuscript.md §5.4–§5.5,
 * technical-design-outline-sections.md §3): check which pages a rebuild touches and what is in the
 * way, then change headings (text and level), move, set aside and delete the textboxes. A changed
 * heading is written with its #s and gets the import's style for its level; if that makes it taller,
 * its page is laid out again from there. A textbox that stays on its page only gets a new place
 * (it keeps its number and tag); one that goes to another page is written there again with its
 * style and tag, then removed from where it was. One backup of every textbox on the pages touched (when Settings asks for backups),
 * one save before anything changes, our titles put right afterwards.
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
async function headingEdit(block: OutlineBlock, text: string, level: number): Promise<HeadingEdit> {
  const style = styleForLevel(getSettings().import.structure, level);
  const height = await estimateTextboxHeight(text, block.rect.right - block.rect.left, style.fontSize, style.fontPath);
  return {text, style, rect: {...block.rect, bottom: block.rect.top + Math.ceil(height)}};
}

/** The headings the plan changes: a new text, a new level or both. */
async function plannedEdits(blocks: OutlineBlock[], planned: PlannedOrder): Promise<Map<string, HeadingEdit>> {
  const edits = new Map<string, HeadingEdit>();
  const after = new Map(planned.order.map(block => [block.key, block]));
  for (const block of blocks) {
    const planning = after.get(block.key);
    if (planning && (planned.levels.has(block.key) || planned.texts.has(block.key))) {
      // A thinking page's title looks like a `#` heading.
      edits.set(block.key, await headingEdit(block, planning.text, block.kind === 'aside' ? 1 : planning.level ?? 0));
    }
  }
  return edits;
}

/**
 * Headings without `#`s on the pages the plan writes anyway get them now. One that would grow is
 * left alone on a page that isn't laid out again (`rebuilt`): the user asked for no change there.
 */
async function missingHashes(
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
    const edit = await headingEdit(block, writtenHeadingText(block.text, block.level as HeadingLevel), block.level as number);
    if (rebuilt.has(block.page) || !grows(block, edit)) {
      added.set(block.key, edit);
    }
  }
  return added;
}

/** Reads the touched pages and says what stands in the way of the rebuild. */
export async function checkRebuild(
  notePath: string,
  pageCount: number,
  blocks: OutlineBlock[],
  planned: PlannedOrder,
  review: ReviewPages,
): Promise<RebuildCheck> {
  const area = await pageArea(notePath, blocks);
  const frame: PageFrame = {top: area.top, bottom: area.bottom};
  const layoutSettings = getSettings().layout;
  const edits = await plannedEdits(blocks, planned);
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
  const dividerBlock = newDivider || layout?.dividerPage != null ? await asideDividerBlock(area) : null;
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
  const read = await readTouchedPages(notePath, pages, review, (page, elements) => {
    // A page whose headings only change in place keeps everything where it is.
    if (!rebuilt.has(page)) {
      return null;
    }
    const loose = looseHandwriting(elements);
    stray += loose.stray;
    return loose.inTheWay ? {page, kind: 'handwriting', reason: HANDWRITING_IN_THE_WAY} : null;
  });
  blockers.push(...read.blockers);
  const takeover = read.takeover;
  return {layout, headings, aside, divider, pages, frame, blockers, takeover, stray};
}

/**
 * The area textboxes are stacked in: the page layout's text area (technical-design-settings-layout-files.md
 * §1). Without the page size, from the textboxes' extent.
 */
async function pageArea(notePath: string, blocks: OutlineBlock[]): Promise<Rect> {
  const size = await readPageSizeForDiagnostics(notePath, 0);
  if (typeof size !== 'string') {
    return textArea(size, getSettings().layout);
  }
  return {
    left: Math.max(0, Math.min(...blocks.map(block => block.rect.left))),
    right: Math.max(...blocks.map(block => block.rect.right)),
    top: Math.max(0, Math.min(...blocks.map(block => block.rect.top))),
    bottom: Math.max(...blocks.map(block => block.rect.bottom)),
  };
}

export async function applyOutlinePlan(
  notePath: string,
  pageCount: number,
  blocks: OutlineBlock[],
  planned: PlannedOrder,
  check: RebuildCheck,
  onProgress: (message: string) => void,
): Promise<{message: string; backupPath: string | null}> {
  if (check.blockers.length > 0) {
    throw new Error('Something on these pages is in the way of the changes.');
  }
  const placements = new Map([...(check.layout?.placements ?? []), ...check.aside]);
  const removed = new Set(planned.deleted.map(block => block.key));
  const changed = blocks.filter(
    block => placements.has(block.key) || removed.has(block.key) || check.headings.has(block.key),
  );
  // Pages before the aside area first (text that grew, a divider of its own), then at the end.
  const insertCount = check.layout?.insertCount ?? 0;
  const count = pageCount + insertCount;
  const append = Math.max(
    check.layout?.appendCount ?? 0,
    ...[...check.aside.values(), ...(check.divider ? [check.divider] : [])].map(place => place.page + 1 - count),
    0,
  );

  const {backupPath, takenOver, titlesNote} = await rewritePages(
    notePath,
    pageCount,
    {
      reason: 'changing the order of textboxes',
      pages: check.pages,
      blocks: changed,
      insert: {at: check.layout?.insertAt ?? pageCount, count: insertCount},
      append,
      retitle: [...check.headings.keys()],
      edits: (found, {now, at}) => {
        const modify = new Map<number, Element[]>();
        const remove = new Map<number, number[]>();
        const inserts = new Map<number, StyledTextboxInsert[]>();
        const add = <T>(map: Map<number, T[]>, page: number, item: T) => map.set(page, [...(map.get(page) ?? []), item]);
        if (check.divider) {
          add(inserts, check.divider.page, asideDividerInsert(check.divider));
        }
        for (const block of changed) {
          const element = withHeading(
            found.get(block.key) as TextElement,
            removed.has(block.key) ? undefined : check.headings.get(block.key),
            now,
          );
          const place = placements.get(block.key);
          // A textbox that stays on its page only gets its new place; one that goes is written there again.
          if (!removed.has(block.key) && (!place || place.page === at(block.page))) {
            add(modify, block.page, {
              ...element,
              textBox: {...element.textBox, textRect: place?.rect ?? element.textBox.textRect},
            } as Element);
            continue;
          }
          add(remove, block.page, element.numInPage);
          if (place) {
            add(inserts, place.page, insertOf(element, place));
          }
        }
        return {modify, remove, inserts};
      },
      // Titles over linked files' names follow their dividers (technical-design-linked-files.md §4).
      titles: ({written, at}) => [...check.pages.map(at), ...written],
    },
    onProgress,
  );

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
  return {message: `${counts.join(', ')} on ${plural(check.pages.length, 'page')}.${titlesNote}`, backupPath};
}

/**
 * The textbox as its heading edit wants it: text, size, weight and height, without the mark (the text
 * says what it is); as it was without an edit.
 */
function withHeading(element: TextElement, edit: HeadingEdit | undefined, now: Date): TextElement {
  if (!edit) {
    return element;
  }
  return {
    ...element,
    userData: withHeadingMark(typeof element.userData === 'string' ? element.userData : null, false, now) ?? element.userData,
    textBox: {
      ...element.textBox,
      textContentFull: edit.text,
      fontSize: edit.style.fontSize,
      textBold: edit.style.bold ? 1 : 0,
      fontPath: edit.style.fontPath,
      textRect: edit.rect,
    },
  } as TextElement;
}

/** A textbox written on another page: its text, style and tag go along. */
function insertOf(element: TextElement, place: Placement): StyledTextboxInsert {
  return {
    text: element.textBox.textContentFull ?? '',
    rect: place.rect,
    userData: typeof element.userData === 'string' ? element.userData : null,
    style: textboxStyle(element.textBox as TextboxData),
  };
}
