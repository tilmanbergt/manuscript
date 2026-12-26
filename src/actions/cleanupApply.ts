import type {Element} from 'sn-plugin-lib';
import {pieceTag, withHeadingMark} from '../domain/blockTag';
import {
  blocksInScope,
  cleanupRange,
  fileStartsPage,
  fitText,
  groupText,
  layoutCleanup,
  pieceGroups,
  type CleanupBox,
} from '../domain/cleanupLayout';
import {writtenHeadingText} from '../domain/headingRule';
import type {HeadingLevel} from '../domain/headingText';
import {styleForLevel, type LevelStyle} from '../domain/importSettings';
import type {Placement} from '../domain/outlineLayout';
import type {OutlineBlock} from '../domain/outlineModel';
import type {PlannedOrder} from '../domain/outlinePlan';
import {startsPage, textArea} from '../domain/pageLayout';
import {plural} from '../domain/plural';
import {isNormalTextElement} from '../domain/textboxEditPlan';
import {takeoverNote} from '../domain/noteTitlesPlan';
import {strayNote} from '../domain/strayMarks';
import type {Rect, TextboxData} from '../domain/textboxModel';
import {getSettings} from '../storage/settingsFile';
import {readPageSizeForDiagnostics} from '../supernote/noteElements';
import {textboxStyle, type StyledTextboxInsert} from '../domain/textboxInsert';
import {measureTextboxHeight} from '../supernote/textboxMetrics';
import {rewritePages, type TextElement} from './pageRewrite';
import {looseHandwriting, readTouchedPages, type RebuildBlocker, type ReviewPages} from './rewriteCheck';

/**
 * Clean up layout (technical-design-settings-layout-files.md §2): the whole note or one linked
 * file laid out again — every block in the page layout's text area, in the style of its kind and
 * level, a new page before each file and before headings set to break; blocks too tall for the
 * text area cut into pieces, pieces cut before joined first. A clean up is planned on its own
 * (`useOutline` makes it replace any other change). For a file, pages are inserted or removed
 * before the next file, so the files after it don't move; pages left without text are removed
 * unless they hold handwriting, which stays where it is. One backup (when Settings asks for backups), one save before, our titles
 * put right afterwards.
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
function styleOf(block: OutlineBlock): LevelStyle | null {
  if (block.placeholder) {
    return null;
  }
  return styleForLevel(getSettings().import.structure, block.kind === 'file' ? 1 : block.level ?? 0);
}

/** What is on a page besides the scope's textboxes: handwriting, other textboxes. */
function pageContents(elements: Element[], scoped: Set<number>) {
  const {inTheWay, stray} = looseHandwriting(elements);
  const otherText = elements.some(element => isNormalTextElement(element) && !scoped.has(element.numInPage));
  return {loose: inTheWay, stray, otherText};
}

export async function checkCleanup(
  notePath: string,
  pageCount: number,
  blocks: OutlineBlock[],
  planned: PlannedOrder,
  review: ReviewPages,
): Promise<CleanupCheck> {
  const scope = planned.cleanup;
  if (!scope) {
    throw new Error('No clean up is planned.');
  }
  const size = await readPageSizeForDiagnostics(notePath, 0);
  if (typeof size === 'string') {
    throw new Error(`Could not read the page size (${size}).`);
  }
  const layout = getSettings().layout;
  const area = textArea(size, layout);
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

  // Each page once: what else is on it.
  const pages = Array.from({length: range.last - range.first + 1}, (_, index) => range.first + index);
  const scopedByPage = new Map<number, Set<number>>();
  for (const block of scoped) {
    const at = original.get(block.key) ?? block;
    scopedByPage.set(at.page, (scopedByPage.get(at.page) ?? new Set()).add(at.numInPage));
  }
  const handwriting: number[] = [];
  const keep = new Set<number>();
  let stray = 0;
  const read = await readTouchedPages(notePath, pages, review, (page, elements) => {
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
  blockers.push(...read.blockers);
  const takeover = read.takeover;

  // The new textboxes: pieces joined, styled, measured, cut to fit.
  const groups: CleanupGroup[] = [];
  const boxes: CleanupBox[] = [];
  let split = 0;
  let joined = 0;
  for (const group of pieceGroups(scoped)) {
    const head = group[0];
    const at = original.get(head.key) ?? head;
    const style = styleOf(head);
    // A heading marked or under a NOTE title only gets its #s here, so they are measured with it.
    const text = writtenHeadingText(groupText(group), head.kind === 'heading' ? (head.level as HeadingLevel) : 0);
    const fontSize = style?.fontSize ?? 0;
    const fitted =
      style === null
        ? [{text, height: Math.min(at.rect.bottom - at.rect.top, area.bottom - area.top)}]
        : await fitText({text, area, fontSize, fontPath: style.fontPath, measureHeight: measureTextboxHeight});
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

function styled(element: TextElement, style: LevelStyle | null) {
  const own = textboxStyle(element.textBox as TextboxData);
  return style ? {...own, fontSize: style.fontSize, textBold: style.bold ? 1 : 0, fontPath: style.fontPath} : own;
}

export async function applyCleanup(
  notePath: string,
  pageCount: number,
  blocks: OutlineBlock[],
  check: CleanupCheck,
  onProgress: (message: string) => void,
): Promise<{message: string; backupPath: string | null}> {
  if (check.blockers.length > 0) {
    throw new Error('Something on these pages is in the way of the clean up.');
  }
  const original = new Map(blocks.map(block => [block.key, block]));
  const at = (block: OutlineBlock) => original.get(block.key) ?? block;
  const extra = Math.max(0, check.pageCount - (check.range.last - check.range.first + 1));

  const {backupPath, titlesNote} = await rewritePages(
    notePath,
    pageCount,
    {
      reason: 'cleaning up the layout',
      pages: check.pages,
      blocks: check.groups.flatMap(group => group.blocks).map(at),
      // Pages added after the range, so the files after it don't move.
      insert: {at: check.range.last + 1, count: extra},
      edits: (found, {now}) => {
        const modify = new Map<number, Element[]>();
        const remove = new Map<number, number[]>();
        const inserts = new Map<number, StyledTextboxInsert[]>();
        const add = <T>(map: Map<number, T[]>, page: number, item: T) => map.set(page, [...(map.get(page) ?? []), item]);
        for (const group of check.groups) {
          const head = at(group.blocks[0]);
          const element = found.get(head.key) as TextElement;
          const place = check.placements.get(group.pieces[0].id) as Placement;
          const own = typeof element.userData === 'string' ? element.userData : null;
          // The #s are in a heading's text now: its mark goes.
          const userData = head.kind === 'heading' ? withHeadingMark(own, false, now) : own;
          // One block that stays one textbox on its page is changed in place.
          if (group.blocks.length === 1 && group.pieces.length === 1 && place.page === head.page) {
            const style = styled(element, group.style);
            add(modify, head.page, {
              ...element,
              userData: userData ?? element.userData,
              textBox: {
                ...element.textBox,
                textContentFull: group.pieces[0].text,
                fontSize: style.fontSize,
                textBold: style.textBold,
                fontPath: style.fontPath,
                textRect: place.rect,
              },
            } as Element);
            continue;
          }
          for (const block of group.blocks) {
            add(remove, at(block).page, (found.get(block.key) as TextElement).numInPage);
          }
          group.pieces.forEach((piece, index) => {
            const target = check.placements.get(piece.id) as Placement;
            add(inserts, target.page, {
              text: piece.text,
              rect: target.rect,
              userData: pieceTag(userData, index, now),
              style: styled(element, group.style),
            });
          });
        }
        return {modify, remove, inserts};
      },
      remove: check.removable,
      // Our titles follow the dividers and headings: on every page of the note (Settings), or on those
      // from the first one laid out.
      titles: ({pageCount: count}) => {
        const from = getSettings().outline.cleanupTitles ? 0 : check.range.first;
        return Array.from({length: Math.max(0, count - from)}, (_, index) => from + index);
      },
    },
    onProgress,
  );

  const textboxes = check.groups.reduce((sum, group) => sum + group.pieces.length, 0);
  return {
    message: `Laid out ${plural(textboxes, 'textbox', 'textboxes')} on ${plural(check.pageCount, 'page')}${
      check.removable.length > 0 ? `, ${plural(check.removable.length, 'empty page')} removed` : ''
    }.${titlesNote}`,
    backupPath,
  };
}
