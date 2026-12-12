import type {Element} from 'sn-plugin-lib';
import {withHeadingMark} from '../domain/blockTag';
import {relevel} from '../domain/headingRule';
import type {HeadingLevel} from '../domain/headingText';
import {styleForLevel, type LevelStyle} from '../domain/importSettings';
import {layoutAside, layoutNote, type NoteRebuild, type PageFrame, type Placement} from '../domain/outlineLayout';
import type {OutlineBlock} from '../domain/outlineModel';
import type {PlannedOrder} from '../domain/outlinePlan';
import {startsPage, textArea} from '../domain/pageLayout';
import {plural} from '../domain/plural';
import {takeoverNote} from '../domain/noteTitlesPlan';
import type {Rect, TextboxData} from '../domain/textboxModel';
import {getSettings} from '../storage/settingsFile';
import {readPageSizeForDiagnostics} from '../supernote/noteElements';
import {textboxStyle, type StyledTextboxInsert} from '../supernote/noteTextInsertion';
import {estimateTextboxHeight} from '../supernote/textboxMetrics';
import {ASIDE_DIVIDER_KEY, asideDividerBlock, asideDividerInsert} from './asideArea';
import {rewritePages, type TextElement} from './pageRewrite';
import {HANDWRITING_IN_THE_WAY, hasLooseHandwriting, readTouchedPages, type RebuildBlocker, type ReviewPages} from './rewriteCheck';

/**
 * Applying the Outline's planned changes (technical-design-manuscript.md §5.4–§5.5,
 * technical-design-outline-sections.md §3): check which pages a rebuild touches and what is in the
 * way, then change heading levels, move, set aside and delete the textboxes. A level change
 * rewrites the textbox's #s and gives it the import's style for its level; if that makes it taller,
 * its page is laid out again from there. A textbox that stays on its page only gets a new place
 * (it keeps its number and tag); one that goes to another page is written there again with its
 * style and tag, then removed from where it was. One backup of every textbox on the pages touched (when Settings asks for backups),
 * one save before anything changes, our titles put right afterwards.
 */

export type RebuildCheck = {
  layout: NoteRebuild | null;
  /** Headings whose level changes: their new text, style and size (at their old place). */
  levels: Map<string, LevelEdit>;
  aside: Map<string, Placement>;
  /** Where a new aside divider goes (after the inserted pages), or null. */
  divider: Placement | null;
  /** Every page the changes touch: rebuilt, or losing a set-aside or deleted block (as the note is now). */
  pages: number[];
  frame: PageFrame;
  blockers: RebuildBlocker[];
  /** NOTE titles of others the apply takes over (technical-design-note-title-takeover.md §4). */
  takeover: number;
};

/** A level change: the new text, the default-heading mark (`relevel`), the level's style and the new rect. */
export type LevelEdit = {text: string; marked: boolean; style: LevelStyle; rect: Rect};

/** Below this, a new height is the same height (measuring isn't exact to the pixel). */
const GROWN_PX = 4;

/**
 * Every level change with its new text, its level's whole style (the text font included,
 * `styleForLevel`) and its size measured in that style.
 */
async function levelEdits(blocks: OutlineBlock[], planned: PlannedOrder): Promise<Map<string, LevelEdit>> {
  const edits = new Map<string, LevelEdit>();
  const staying = new Set(planned.order.map(block => block.key));
  const settings = getSettings();
  const structure = settings.import.structure;
  const context = {defaultLevel: settings.outline.defaultHeadingLevel};
  for (const block of blocks) {
    const change = planned.levels.get(block.key);
    if (!change || !staying.has(block.key)) {
      continue;
    }
    const {text, marked} = relevel(block.text, change.to as 0 | HeadingLevel, context);
    const style = styleForLevel(structure, change.to);
    const height = await estimateTextboxHeight(text, block.rect.right - block.rect.left, style.fontSize, style.fontPath);
    edits.set(block.key, {text, marked, style, rect: {...block.rect, bottom: block.rect.top + Math.ceil(height)}});
  }
  return edits;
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
  const levels = await levelEdits(blocks, planned);
  // A heading that grows lays its page out again; one that shrinks keeps its place.
  const heights = new Map(
    [...levels]
      .filter(([key, edit]) => {
        const block = blocks.find(item => item.key === key);
        return !!block && edit.rect.bottom - block.rect.bottom > GROWN_PX;
      })
      .map(([key, edit]) => [key, edit.rect.bottom - edit.rect.top]),
  );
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
  const layout = layoutNote(
    layoutBlocks,
    planned.order.map(block => block.key),
    planAside >= 0 ? planAside : planned.order.length,
    frame,
    pageCount,
    heights,
    legacy,
  );
  const removedPages = [...planned.aside, ...planned.deleted].map(
    block => block.page,
  );
  const rebuilt = new Set([...(layout?.pages ?? []), ...removedPages]);
  const levelPages = blocks.filter(block => levels.has(block.key)).map(block => block.page);
  const pages = [...new Set([...rebuilt, ...levelPages])].sort((a, b) => a - b);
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
  const read = await readTouchedPages(notePath, pages, review, (page, elements) =>
    // A page whose headings only change in place keeps everything where it is.
    rebuilt.has(page) && hasLooseHandwriting(elements) ? {page, kind: 'handwriting', reason: HANDWRITING_IN_THE_WAY} : null,
  );
  blockers.push(...read.blockers);
  const takeover = read.takeover;
  return {layout, levels, aside, divider, pages, frame, blockers, takeover};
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
    block => placements.has(block.key) || removed.has(block.key) || check.levels.has(block.key),
  );
  // Pages before the aside area first (text that grew, a divider of its own), then at the end.
  const insertCount = check.layout?.insertCount ?? 0;
  const count = pageCount + insertCount;
  const append = Math.max(
    check.layout?.appendCount ?? 0,
    ...[...check.aside.values(), ...(check.divider ? [check.divider] : [])].map(place => place.page + 1 - count),
    0,
  );

  const {backupPath, takenOver} = await rewritePages(
    notePath,
    pageCount,
    {
      reason: 'changing the order of textboxes',
      pages: check.pages,
      blocks: changed,
      insert: {at: check.layout?.insertAt ?? pageCount, count: insertCount},
      append,
      edits: (found, {now, at}) => {
        const modify = new Map<number, Element[]>();
        const remove = new Map<number, number[]>();
        const inserts = new Map<number, StyledTextboxInsert[]>();
        const add = <T>(map: Map<number, T[]>, page: number, item: T) => map.set(page, [...(map.get(page) ?? []), item]);
        if (check.divider) {
          add(inserts, check.divider.page, asideDividerInsert(check.divider));
        }
        for (const block of changed) {
          const element = withLevel(
            found.get(block.key) as TextElement,
            removed.has(block.key) ? undefined : check.levels.get(block.key),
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
    check.levels.size > 0 ? `${plural(check.levels.size, 'heading level')} changed` : null,
    moves > 0 ? `${plural(moves, 'block')} moved` : null,
    planned.aside.length > 0 ? `${planned.aside.length} set aside` : null,
    planned.deleted.length > 0 ? `${planned.deleted.length} deleted` : null,
    check.divider ? '“Set aside” started' : null,
    takeoverNote(takenOver),
  ].filter(Boolean);
  return {message: `${counts.join(', ')} on ${plural(check.pages.length, 'page')}.`, backupPath};
}

/** The textbox with its heading's new level: text, mark, size, weight and height; as it was without one. */
function withLevel(element: TextElement, edit: LevelEdit | undefined, now: Date): TextElement {
  if (!edit) {
    return element;
  }
  return {
    ...element,
    userData: withHeadingMark(typeof element.userData === 'string' ? element.userData : null, edit.marked, now) ?? element.userData,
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
