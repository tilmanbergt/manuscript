import {scanTextBoxes, shownScan} from '../../src/actions/textboxScan';
import {checkOutlineChange, outlineChange as planned} from '../../src/actions/outlineChange';
import {firstStatus} from '../../src/actions/blockStatus';
import {pendingChanges, shownPages, writeChange, type NoteChange} from '../../src/actions/note/changeNote';
import {readLinkedNote, writeLinkedFiles, writeResultText} from '../../src/actions/linkedFiles';
import {restoreTitles} from '../../src/actions/ownElements';
import {thinkingLink, thinkingMove} from '../../src/actions/thinkingPages';
import {CLEANUP_KEY, plannedOrder, type PlannedChange} from '../../src/domain/outlinePlan';
import {buildOutline, type BlockStatus, type OutlineBlock} from '../../src/domain/outlineModel';
import {newThinkingPage, thinkingPages} from '../../src/domain/thinkingPages';
import {homeOf} from '../../src/domain/thinkingPages';
import type {CleanupScope} from '../../src/domain/cleanupLayout';
import {newBlockId} from '../../src/domain/blockTag';
import {readBlockStatuses, writeBlockStatus} from '../../src/storage/blockStatusStore';
import {getSettings} from '../../src/storage/settingsFile';
import {NOTE_PATH, state} from './fakeNote';

/**
 * The card's actions as a user starts them, on the fake note. The recordings call only these, so
 * the code behind an action can change while its recorded result stays.
 */

/** Runs a change by itself, as when nothing else waits; gives its message. */
const run = async (change: NoteChange): Promise<string> => (await writeChange(change)).message;

async function outline(): Promise<{blocks: OutlineBlock[]; links: Awaited<ReturnType<typeof scanTextBoxes>>['links']}> {
  const scan =
    (pendingChanges(NOTE_PATH) > 0 && shownScan(NOTE_PATH)) ||
    (await scanTextBoxes({notePath: NOTE_PATH, currentPage: null, scope: 'wholeNote', config: getSettings().export.rules}));
  return {blocks: buildOutline(scan.items, {}, {}), links: scan.links};
}

const named = (blocks: OutlineBlock[], text: string): OutlineBlock => {
  const block = blocks.find(item => item.text === text);
  if (!block) {
    throw new Error(`No textbox "${text}" on the example note: ${blocks.map(item => item.text).join(' | ')}`);
  }
  return block;
};

/** A planned change with a textbox's words in place of its key. */
export type Ask = PlannedChange extends infer Change ? (Change extends {key: string} ? Change : never) : never;

/** The change of the outline as the card makes it after its check, or what is in the way. */
export async function outlineEdit(asks: Array<Ask | {kind: 'cleanup'; key: string; scope: CleanupScope}>): Promise<{change: NoteChange; note: string} | string> {
  const {blocks} = await outline();
  const key = (text: string) => (text === CLEANUP_KEY ? text : named(blocks, text).key);
  const plan = asks.map(ask =>
    ask.kind === 'move' ? {...ask, key: key(ask.key), before: ask.before === 'end' ? ask.before : key(ask.before)} : {...ask, key: key(ask.key)},
  ) as PlannedChange[];
  const check = await checkOutlineChange(NOTE_PATH, blocks, plannedOrder(blocks, plan));
  if (check.blockers.length > 0) {
    return `Blocked: ${check.blockers.map(item => `page ${item.page + 1} ${item.kind}`).join(', ')}`;
  }
  return {change: planned(NOTE_PATH, blocks, plan, check), note: 'note' in check ? check.note : ''};
}

export async function outlineChange(asks: Ask[]): Promise<string> {
  const made = await outlineEdit(asks);
  return typeof made === 'string' ? made : run(made.change);
}

export async function cleanUp(scope: CleanupScope): Promise<string> {
  const made = await outlineEdit([{kind: 'cleanup', key: CLEANUP_KEY, scope}]);
  return typeof made === 'string' ? made : `${made.note} | ${await run(made.change)}`;
}

export async function setStatus(text: string, status: BlockStatus): Promise<string> {
  const block = named((await outline()).blocks, text);
  if (!block.tagId) {
    await run(firstStatus(NOTE_PATH, block, newBlockId(new Date()), status));
    return JSON.stringify(Object.values(await readBlockStatuses()));
  }
  return JSON.stringify(Object.values(await writeBlockStatus(block.tagId, status)));
}

export const restore = (): Promise<string> => restoreTitles(NOTE_PATH, state.pages.length);

/** Moves a paragraph to a thinking page: a new one, or an open one by its number. */
export async function thinkingMoveOf(text: string, onto: number | null): Promise<NoteChange> {
  const {blocks, links} = await outline();
  const pageCount = shownPages(NOTE_PATH)?.size ?? state.pages.length;
  const block = named(blocks, text);
  const home = homeOf(blocks, block, true);
  const target = thinkingPages(blocks, links, pageCount).find(page => page.number === onto) ?? newThinkingPage(blocks, home, text);
  return thinkingMove({notePath: NOTE_PATH, pageCount, target, source: {kind: 'paragraph' as const, block}, home}, block.page);
}

export const moveToThinking = async (text: string, onto: number | null): Promise<string> => run(await thinkingMoveOf(text, onto));

export async function newThinking(about: string): Promise<string> {
  const {blocks} = await outline();
  const home = named(blocks, about);
  const target = newThinkingPage(blocks, homeOf(blocks, home, false), about);
  return run(thinkingMove({notePath: NOTE_PATH, pageCount: state.pages.length, target, source: null, home}, home.page));
}

export async function linkSection(about: string, onto: number): Promise<string> {
  const {blocks, links} = await outline();
  const target = thinkingPages(blocks, links, state.pages.length).find(page => page.number === onto);
  if (!target) {
    throw new Error(`No thinking page ${onto}.`);
  }
  return run(thinkingLink({notePath: NOTE_PATH, pageCount: state.pages.length, target, source: null, home: named(blocks, about)}));
}

/** Writes the linked files from the note as it is. */
export async function updateFiles(): Promise<string> {
  if (!(await readLinkedNote(NOTE_PATH, state.pages.length))) {
    return 'No files.';
  }
  return writeResultText(await writeLinkedFiles({notePath: NOTE_PATH, pageCount: state.pages.length}));
}
