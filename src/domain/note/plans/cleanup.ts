import {pieceTag, withHeadingMark} from '../../blockTag';
import {
  blocksInScope,
  cleanupRange,
  fileStartsPage,
  fitText,
  groupText,
  layoutCleanup,
  pieceGroups,
  type CleanupBox,
} from '../../cleanupLayout';
import {writtenHeadingText} from '../../headingRule';
import type {HeadingLevel} from '../../headingText';
import {styleForLevel, type LevelStyle} from '../../importSettings';
import {takeoverNote} from '../../noteTitlesPlan';
import type {Placement} from '../../outlineLayout';
import type {OutlineBlock} from '../../outlineModel';
import type {PlannedOrder} from '../../outlinePlan';
import {startsPage, textArea} from '../../pageLayout';
import {plural} from '../../plural';
import type {PluginSettings} from '../../settingsModel';
import {strayNote} from '../../strayMarks';
import {isNormalTextElement} from '../../textboxEditPlan';
import type {TextboxStyle} from '../../textboxInsert';
import type {Rect} from '../../textboxModel';
import {editOn, pageAfterInsert, withStaleTitles, type NoteEdit} from '../edit';
import type {NotePage} from '../model';
import {checkPages, looseHandwriting, type PlanContext, type RebuildBlocker} from './pageCheck';

/**
 * Clean up layout (technical-design-settings-layout-files.md §2): the whole note or one linked
 * file laid out again — every block in the page layout's text area, in the style of its kind and
 * level, a new page before each file and before headings set to break; blocks too tall for the
 * text area cut into pieces, pieces cut before joined first. A clean up is planned on its own
 * (`useOutline` makes it replace any other change). For a file, pages are inserted or removed
 * before the next file, so the files after it don't move; pages left without text are removed
 * unless they hold handwriting, which stays where it is. Pure.
 */

/** One block of its file (with the pieces cut from it) and the textboxes it becomes. */
type CleanupGroup = {
  blocks: OutlineBlock[];
  pieces: Array<{id: string; text: string}>;
  /** The style of its kind and level; null keeps its own (a protected block's placeholder). */
  style: LevelStyle | null;
};

export type CleanupCheck = {
  kind: 'cleanup';
  /** The pages it lays out. */
  pages: number[];
  blockers: RebuildBlocker[];
  groups: CleanupGroup[];
  placements: Map<string, Placement>;
  range: {first: number; last: number};
  /** Pages the scope fills afterwards, from its first page. */
  pageCount: number;
  /** Pages of the range that hold handwriting: it stays where it is. */
  handwriting: number[];
  /** Pages of the range that are left without text and can go (no handwriting on them). */
  removable: number[];
  area: Rect;
  /** Short line for the check: what is split, what stays. */
  note: string;
};

/**
 * The style a block gets (`styleForLevel`): its level's, a file's divider as `#`, the text font for
 * all. A protected block's placeholder keeps its own style.
 */
function styleOf(settings: PluginSettings, block: OutlineBlock): LevelStyle | null {
  if (block.placeholder) {
    return null;
  }
  return styleForLevel(settings.import.structure, block.kind === 'file' ? 1 : block.level ?? 0);
}

/** What is on a page besides the scope's textboxes: handwriting, other textboxes. */
function pageContents(elements: NotePage, scoped: Set<number>) {
  const {inTheWay, stray} = looseHandwriting(elements);
  const otherText = elements.some(element => isNormalTextElement(element) && !scoped.has(element.numInPage));
  return {loose: inTheWay, stray, otherText};
}

export async function checkCleanup(
  context: PlanContext,
  blocks: OutlineBlock[],
  planned: PlannedOrder,
): Promise<CleanupCheck> {
  const scope = planned.cleanup;
  if (!scope) {
    throw new Error('No clean up is planned.');
  }
  const {pageSize, settings} = context;
  if (!pageSize) {
    throw new Error('Could not read the page size.');
  }
  const {layout} = settings;
  const area = textArea(pageSize, layout);
  const scoped = blocksInScope(planned.order, scope);
  const original = new Map(blocks.map(block => [block.key, block]));
  const range = cleanupRange(
    scoped.map(block => original.get(block.key) ?? block),
    blocks,
    scope,
  );
  if (!range) {
    throw new Error('Nothing to clean up.');
  }
  const blockers: RebuildBlocker[] = [];
  if (scope.kind === 'file' && !fileStartsPage(blocks, scope.sourceId)) {
    blockers.push({
      page: range.first,
      kind: 'plan',
      reason: 'the file shares its first page with the file before: clean up the whole note once first',
    });
  }

  // What else is on each page.
  const pages = Array.from({length: range.last - range.first + 1}, (_, index) => range.first + index);
  const scopedByPage = new Map<number, Set<number>>();
  for (const block of scoped) {
    const at = original.get(block.key) ?? block;
    scopedByPage.set(at.page, (scopedByPage.get(at.page) ?? new Set()).add(at.numInPage));
  }
  const handwriting: number[] = [];
  const keep = new Set<number>();
  let stray = 0;
  const {blockers: inTheWay, takeover} = checkPages(context, pages, (page, elements) => {
    const contents = pageContents(elements, scopedByPage.get(page) ?? new Set());
    stray += contents.stray;
    if (contents.loose) {
      handwriting.push(page);
    }
    // A page with only a stray mark stays too: nothing of the user's pen is removed.
    if (contents.loose || contents.stray > 0 || contents.otherText) {
      keep.add(page);
    }
    return null;
  });
  blockers.push(...inTheWay);

  // The new textboxes: pieces joined, styled, measured, cut to fit.
  const groups: CleanupGroup[] = [];
  const boxes: CleanupBox[] = [];
  let split = 0;
  let joined = 0;
  for (const group of pieceGroups(scoped)) {
    const head = group[0];
    const at = original.get(head.key) ?? head;
    const style = styleOf(settings, head);
    // A heading marked or under a NOTE title only gets its #s here, so they are measured with it.
    const text = writtenHeadingText(groupText(group), head.kind === 'heading' ? (head.level as HeadingLevel) : 0);
    const fontSize = style?.fontSize ?? 0;
    const fitted =
      style === null
        ? [{text, height: Math.min(at.rect.bottom - at.rect.top, area.bottom - area.top)}]
        : await fitText({text, area, fontSize, fontPath: style.fontPath, measureHeight: context.measureHeight});
    if (fitted.length > group.length) {
      split++;
    } else if (fitted.length < group.length) {
      joined++;
    }
    const pieces = fitted.map((piece, index) => ({id: `${head.key}#${index}`, text: piece.text}));
    groups.push({blocks: group, pieces, style});
    // Only a block's first piece can be a heading or start a page; the layout's gap above it.
    const heading = head.kind === 'heading' || head.kind === 'file';
    fitted.forEach((piece, index) =>
      boxes.push({
        id: pieces[index].id,
        height: piece.height,
        gap: index === 0 && heading ? layout.headingGap : layout.blockGap,
        heading: index === 0 && heading,
        startsPage:
          index === 0 &&
          startsPage({kind: head.kind, level: head.kind === 'heading' ? head.level : null}, layout),
      }),
    );
  }
  const {placements, pageCount: filled} = layoutCleanup(boxes, area, range.first);
  const removable = pages.filter(page => page >= range.first + filled && !keep.has(page));
  const note = [
    split > 0 ? `${plural(split, 'long paragraph')} cut to fit` : null,
    joined > 0 ? `${plural(joined, 'cut paragraph')} joined again` : null,
    handwriting.length > 0
      ? `handwriting on ${handwriting.length === 1 ? 'page' : 'pages'} ${handwriting.map(page => page + 1).join(', ')} stays in place`
      : null,
    strayNote(stray),
    takeoverNote(takeover),
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    kind: 'cleanup',
    pages,
    blockers,
    groups,
    placements,
    range,
    pageCount: filled,
    handwriting,
    removable,
    area,
    note,
  };
}

const styled = (own: TextboxStyle, style: LevelStyle | null): TextboxStyle =>
  style ? {...own, fontSize: style.fontSize, textBold: style.bold ? 1 : 0, fontPath: style.fontPath ?? null} : own;

/** The edit that lays the range out as checked. */
export function cleanupEdit({pages, settings}: PlanContext, blocks: OutlineBlock[], check: CleanupCheck, now: Date): NoteEdit {
  if (check.blockers.length > 0) {
    throw new Error('Something on these pages is in the way of the clean up.');
  }
  const original = new Map(blocks.map(block => [block.key, block]));
  const at = (block: OutlineBlock) => original.get(block.key) ?? block;
  const count = Math.max(0, check.pageCount - (check.range.last - check.range.first + 1));
  // Pages added after the range, so the files after it don't move.
  const insert = {at: check.range.last + 1, count};
  const edit = editOn(pages, check.pages, now);
  for (const group of check.groups) {
    const head = at(group.blocks[0]);
    const {element, userData: tag, style: ownStyle} = edit.textbox(head);
    const place = check.placements.get(group.pieces[0].id) as Placement;
    const style = styled(ownStyle, group.style);
    // The #s are in a heading's text now: it needs no mark, not even one for a title taken over.
    const userData = head.kind === 'heading' ? withHeadingMark(element.userData, false, now) ?? element.userData : tag;
    // One block that stays one textbox on its page is changed in place.
    if (group.blocks.length === 1 && group.pieces.length === 1 && place.page === head.page) {
      const {fontSize, textBold, fontPath} = style;
      edit.update(head, {
        userData,
        textBox: {textContentFull: group.pieces[0].text, fontSize, textBold, fontPath, textRect: place.rect},
      });
      continue;
    }
    group.blocks.forEach(block => edit.remove(at(block)));
    group.pieces.forEach((piece, index) => {
      const {page, rect} = check.placements.get(piece.id) as Placement;
      edit.add(page, {text: piece.text, rect, userData: pieceTag(userData, index, now), style});
    });
  }
  // Our titles follow the dividers and headings: on every page of the note (Settings), or on those
  // from the first one laid out.
  const from = settings.outline.cleanupTitles ? 0 : check.range.first;
  const pageCount = pages.size + count - check.removable.length;
  return withStaleTitles(
    edit.finish({
      reason: 'cleaning up the layout',
      insert,
      emptied: check.removable.map(page => pageAfterInsert(insert, page)),
      own: {pages: Array.from({length: Math.max(0, pageCount - from)}, (_, index) => from + index), link: null},
    }),
    pages,
    [],
    {titleLevels: settings.outline.titleLevels, defaultLevel: settings.outline.defaultHeadingLevel},
  );
}

export function cleanupMessage(check: CleanupCheck): string {
  const textboxes = check.groups.reduce((sum, group) => sum + group.pieces.length, 0);
  return `Laid out ${plural(textboxes, 'textbox', 'textboxes')} on ${plural(check.pageCount, 'page')}${
    check.removable.length > 0 ? `, ${plural(check.removable.length, 'empty page')} removed` : ''
  }.`;
}
