import type {Element} from 'sn-plugin-lib';
import {commentTextTag, formatBlockTag, linkTag, thinkingTitleTag} from '../domain/blockTag';
import {rectHeight, rectWidth} from '../domain/geometry';
import {newTextboxStyle} from '../domain/importSettings';
import {takeoverNote} from '../domain/noteTitlesPlan';
import type {OutlineBlock} from '../domain/outlineModel';
import {textArea} from '../domain/pageLayout';
import {isNormalTextElement} from '../domain/textboxEditPlan';
import {textboxStyle, type StyledTextboxInsert} from '../domain/textboxInsert';
import {ELEMENT_TYPE_LINK, type PageElementData, type Rect, type TextboxData} from '../domain/textboxModel';
import {
  belowLinks,
  freeSlot,
  linkSlots,
  linkText,
  placeOnPage,
  sectionTitle,
  statedRect,
  type TextPlace,
} from '../domain/thinkingLinks';
import type {NewThinkingPage, ThinkingPage} from '../domain/thinkingPages';
import {userMessage, withBackup} from '../domain/userMessage';
import {getSettings} from '../storage/settingsFile';
import {elementRect} from '../supernote/elementRect';
import {readNotePageCount, readPageElements, readPageSize, saveNote} from '../supernote/noteElements';
import {insertLinks} from '../supernote/noteLinkElements';
import {recycleElements} from '../supernote/sdkElements';
import {estimateTextboxHeight} from '../supernote/textboxMetrics';
import {ensureBlockId} from './blockStatus';
import {eraseNote} from './noteEdit';
import {changedSinceRead, findBlocksAgain, rewritePages} from './pageRewrite';
import {linksOf} from '../domain/note/scan';
import {noteElement, type ReadElement} from '../domain/note/model';
import {logWarn} from '../utils/log';

/**
 * Making a thinking page, moving a comment or a paragraph there, and linking to it
 * (technical-design-thinking-pages.md §5.1). The text is written on the thinking page first, then
 * the link back to its section; only then it goes from where it was, so a failure on the way never
 * loses it.
 */

/** What moves: a comment (its recognized text) or a paragraph of the text. */
export type MoveSource = {kind: 'comment'; id: string; text: string} | {kind: 'paragraph'; block: OutlineBlock};

export type ThinkingRequest = {
  notePath: string;
  /** The note's pages when the outline was read. */
  pageCount: number;
  /** An open thinking page, or a new one to make. */
  target: ThinkingPage | NewThinkingPage;
  /** The text to move there; null makes an empty new page. */
  source: MoveSource | null;
  /** The section the page links back to, if any. */
  home: OutlineBlock | null;
};

/** `problem`: the text is on its new place, but something after that failed. */
export type ThinkingResult = {message: string; problem: boolean};

const plain = (element: Element) => noteElement(element as unknown as ReadElement);

/** A thinking page in the note: its title's text and its first and last page. */
type PageAt = {name: string; title: string; page: number; lastPage: number};

const pageAt = ({name, block, page, lastPage}: ThinkingPage): PageAt => ({name, title: block.text, page, lastPage});

/** The text as it will stand on the thinking page; its place there comes last (`placed`). */
type Moved = StyledTextboxInsert;

/** The textbox of a paragraph to move, or a new one for a comment's text. */
async function movedText(notePath: string, source: MoveSource, area: Rect, startsPage: boolean): Promise<Moved> {
  if (source.kind === 'comment') {
    const style = newTextboxStyle(getSettings().import.structure, source.text);
    const height = await estimateTextboxHeight(source.text, rectWidth(area), style.fontSize, style.fontPath ?? undefined);
    return {
      text: source.text,
      style,
      rect: {...area, bottom: area.top + Math.ceil(height)},
      // What a page started from is marked, so it can be left out when the page goes into the text.
      userData: startsPage ? formatBlockTag(commentTextTag(new Date())) : null,
    };
  }
  const {block} = source;
  const elements = await readPageElements(notePath, block.page);
  try {
    const found = findBlocksAgain(new Map([[block.page, elements]]), [block]).get(block.key);
    if (!found) {
      throw changedSinceRead(block.page);
    }
    return {
      text: found.textBox.textContentFull ?? '',
      style: textboxStyle(found.textBox as TextboxData),
      rect: {...found.textBox.textRect},
      userData: typeof found.userData === 'string' ? found.userData : null,
    };
  } finally {
    await recycleElements(elements);
  }
}

const placed = (moved: Moved, top: number): StyledTextboxInsert => ({
  ...moved,
  rect: {...moved.rect, top, bottom: top + rectHeight(moved.rect)},
});

/** The title textbox of a new thinking page, in the style of a `#` heading. */
async function titleInsert(name: string, number: number, area: Rect): Promise<StyledTextboxInsert> {
  const style = newTextboxStyle(getSettings().import.structure, `# ${name}`);
  const height = await estimateTextboxHeight(name, rectWidth(area), style.fontSize, style.fontPath ?? undefined);
  return {
    text: name,
    style,
    rect: {...area, bottom: area.top + Math.ceil(height)},
    userData: formatBlockTag(thinkingTitleTag(number, new Date())),
  };
}

/** Where a text of this height goes on an existing thinking page: on its last page, or a new one after it. */
async function placeFor(notePath: string, target: PageAt, height: number, area: Rect): Promise<TextPlace> {
  const elements = await readPageElements(notePath, target.lastPage);
  try {
    const title = target.lastPage === target.page ? titleOn(elements, target) : null;
    return placeOnPage(
      elements as unknown as PageElementData[],
      height,
      area,
      getSettings().layout.blockGap,
      title ? belowLinks(title.bottom) : area.top,
    );
  } finally {
    await recycleElements(elements);
  }
}

/** The title textbox's place among its page's elements; throws when it is no longer there. */
function titleOn(elements: Element[], target: PageAt): Rect {
  const title = elements.find(element => isNormalTextElement(element) && (element.textBox?.textContentFull ?? '').trim() === target.title);
  if (!title?.textBox) {
    throw changedSinceRead(target.page);
  }
  return title.textBox.textRect;
}

/** The place a text would get on an existing thinking page, for the question before it moves. */
export async function checkThinkingPlace(notePath: string, source: MoveSource, target: ThinkingPage): Promise<TextPlace> {
  const area = textArea(await readPageSize(notePath, target.page), getSettings().layout);
  const height =
    source.kind === 'paragraph' ? rectHeight(source.block.rect) : rectHeight((await movedText(notePath, source, area, false)).rect);
  return placeFor(notePath, pageAt(target), height, area);
}

async function checkUnchanged({notePath, pageCount}: ThinkingRequest): Promise<void> {
  if ((await readNotePageCount(notePath)) !== pageCount) {
    throw new Error('Pages were added or removed since the note was read. Close Manuscript and open it again.');
  }
}

/**
 * Reads the page again after a link was written: NOTE's answer alone doesn't say that the link is on
 * the page with its tag, and without it nothing connects the page to the section.
 */
async function checkLinkKept(notePath: string, page: number, homeId: string): Promise<void> {
  const elements = await readPageElements(notePath, page);
  try {
    if (linksOf(page, elements.map(plain)).some(link => link.to === homeId)) {
      return;
    }
    const untagged = elements.some(element => element.type === ELEMENT_TYPE_LINK && !element.userData);
    throw new Error(untagged ? 'NOTE kept the link without the tag that names its section.' : 'NOTE did not keep the link.');
  } finally {
    await recycleElements(elements);
  }
}

/**
 * Puts a link to the section on the thinking page, once. Returns what to add to the message: ""
 * when it is there, else why not. A missing link never stops the text from moving.
 */
async function linkBack(notePath: string, page: PageAt, home: OutlineBlock, homeId: string): Promise<string> {
  try {
    const area = textArea(await readPageSize(notePath, page.page), getSettings().layout);
    let slot: Rect | null = null;
    for (let at = page.page; at <= page.lastPage; at++) {
      const elements = await readPageElements(notePath, at);
      try {
        if (linksOf(at, elements.map(plain)).some(link => link.to === homeId)) {
          return '';
        }
        if (at === page.page) {
          const taken = elements.flatMap(element => statedRect(element as unknown as PageElementData) ?? elementRect(element) ?? []);
          slot = freeSlot(linkSlots(area, titleOn(elements, page).bottom), taken);
        }
      } finally {
        await recycleElements(elements);
      }
    }
    if (!slot) {
      return ` No room for another link on ${page.name}: move a link or make space under the title.`;
    }
    await insertLinks(notePath, page.page, [
      {rect: slot, destPage: home.page, text: linkText(home.text, home.page), userData: formatBlockTag(linkTag(homeId, new Date()))},
    ]);
    await saveNote('linking the thinking page');
    await checkLinkKept(notePath, page.page, homeId);
    return '';
  } catch (error) {
    logWarn('ThinkingPages', 'link not written', error);
    return ` The link to “${sectionTitle(home.text)}” could not be written: ${userMessage(error, 'NOTE gave no reason.')}`;
  }
}

/** The thinking page as written, and what to add to the message about its titles. */
type Written = {at: PageAt; titlesNote: string};

/** Writes a new thinking page at the end of the note, with the text if any. */
async function writeNewPage(
  request: ThinkingRequest,
  {number, name}: NewThinkingPage,
  moved: Moved | null,
  area: Rect,
  onProgress: (message: string) => void,
): Promise<Written> {
  const {notePath, pageCount} = request;
  const title = await titleInsert(name, number, area);
  const top = belowLinks(title.rect.bottom);
  // A text that doesn't fit under the links starts the page's second page.
  const onTitlePage = !moved || top + rectHeight(moved.rect) <= area.bottom;
  const inserts = new Map([[pageCount, [title, ...(moved && onTitlePage ? [placed(moved, top)] : [])]]]);
  if (moved && !onTitlePage) {
    inserts.set(pageCount + 1, [placed(moved, area.top)]);
  }
  const result = await rewritePages(
    notePath,
    pageCount,
    {
      reason: 'making a thinking page',
      pages: [],
      blocks: [],
      append: onTitlePage ? 1 : 2,
      edits: () => ({modify: new Map(), remove: new Map(), inserts}),
      titles: ({written}) => written,
    },
    onProgress,
  );
  return {at: {name, title: name, page: pageCount, lastPage: pageCount + (onTitlePage ? 0 : 1)}, titlesNote: result.titlesNote};
}

/** Writes the text on an existing thinking page: below its text, or on a new page after it. */
async function writeOnPage(
  request: ThinkingRequest,
  target: PageAt,
  moved: Moved,
  area: Rect,
  onProgress: (message: string) => void,
): Promise<Written> {
  const {notePath, pageCount} = request;
  const place = await placeFor(notePath, target, rectHeight(moved.rect), area);
  const newPage = 'newPage' in place;
  const page = newPage ? target.lastPage + 1 : target.lastPage;
  const result = await rewritePages(
    notePath,
    pageCount,
    {
      reason: 'moving a text to a thinking page',
      pages: [],
      blocks: [],
      insert: newPage ? {at: page, count: 1} : undefined,
      edits: () => ({modify: new Map(), remove: new Map(), inserts: new Map([[page, [placed(moved, newPage ? area.top : place.top)]]])}),
      titles: ({written}) => written,
    },
    onProgress,
  );
  return {at: {...target, lastPage: page}, titlesNote: result.titlesNote};
}

/** Takes the moved text from where it was: a comment's handwriting and sign, or the paragraph. */
async function removeSource(
  {notePath, pageCount}: {notePath: string; pageCount: number},
  source: MoveSource,
  onProgress: (message: string) => void,
): Promise<{backupPath: string | null; note: string}> {
  if (source.kind === 'comment') {
    const {backupPath} = await eraseNote(source.id);
    return {backupPath, note: ''};
  }
  const {block} = source;
  const {backupPath, takenOver, titlesNote} = await rewritePages(
    notePath,
    pageCount,
    {
      reason: 'moving a paragraph to a thinking page',
      pages: [block.page],
      blocks: [block],
      edits: found => ({
        modify: new Map(),
        remove: new Map([[block.page, [...found.values()].map(element => element.numInPage)]]),
        inserts: new Map(),
      }),
      titles: () => [block.page],
    },
    onProgress,
  );
  const taken = takeoverNote(takenOver);
  return {backupPath, note: `${taken ? ` ${taken}.` : ''}${titlesNote}`};
}

/**
 * Makes a thinking page or uses an open one, writes the text there, links it to its section and
 * takes the text from where it was. Throws when nothing was moved.
 */
export async function moveToThinkingPage(
  request: ThinkingRequest,
  onProgress: (message: string) => void,
): Promise<ThinkingResult> {
  const {notePath, target, source, home} = request;
  await checkUnchanged(request);
  onProgress('Preparing the thinking page…');
  const homeId = home ? home.tagId ?? (await ensureBlockId(notePath, home)) : null;
  const existing = 'block' in target ? target : null;
  const area = textArea(await readPageSize(notePath, existing?.page ?? 0), getSettings().layout);
  const moved = source ? await movedText(notePath, source, area, !existing) : null;
  if (existing && !moved) {
    throw new Error('There is nothing to move.');
  }
  const written =
    existing && moved
      ? await writeOnPage(request, pageAt(existing), moved, area, onProgress)
      : await writeNewPage(request, target, moved, area, onProgress);

  onProgress('Linking the section…');
  const {at} = written;
  const linkNote = home && homeId ? await linkBack(notePath, at, home, homeId) : '';
  const where = !existing ? `${at.name} is on page ${at.page + 1}.` : `Moved to ${at.name}.`;
  const notes = `${linkNote}${written.titlesNote}`;
  if (!source) {
    return {message: `${where}${notes}`, problem: linkNote !== ''};
  }
  try {
    const removed = await removeSource({notePath, pageCount: await readNotePageCount(notePath)}, source, onProgress);
    return {message: withBackup(`${where}${notes}${removed.note}`, removed.backupPath), problem: linkNote !== ''};
  } catch (error) {
    logWarn('ThinkingPages', 'source not removed', error);
    const what = source.kind === 'comment' ? 'The comment' : 'The paragraph';
    return {
      message: `${where}${notes} ${what} is still on its page too, so the text exists twice: ${userMessage(error, 'it could not be removed.')}`,
      problem: true,
    };
  }
}

/** Links an open thinking page to a section. */
export async function linkToThinkingPage(request: ThinkingRequest & {target: ThinkingPage; home: OutlineBlock}): Promise<ThinkingResult> {
  const {notePath, target, home} = request;
  await checkUnchanged(request);
  const homeId = home.tagId ?? (await ensureBlockId(notePath, home));
  const note = await linkBack(notePath, pageAt(target), home, homeId);
  return note ? {message: note.trim(), problem: true} : {message: `“${sectionTitle(home.text)}” is linked on ${target.name}.`, problem: false};
}
