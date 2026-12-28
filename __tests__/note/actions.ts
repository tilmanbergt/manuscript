import {scanTextBoxes} from '../../src/actions/textboxScan';
import {applyCleanup, checkCleanup} from '../../src/actions/cleanupApply';
import {applyOutlinePlan, checkRebuild} from '../../src/actions/outlineApply';
import {setBlockStatus} from '../../src/actions/blockStatus';
import {readLinkedNote, writeLinkedFiles, writeResultText} from '../../src/actions/linkedFiles';
import {restoreTitles} from '../../src/actions/ownElements';
import {linkToThinkingPage, moveToThinkingPage} from '../../src/actions/thinkingPages';
import {CLEANUP_KEY, plannedOrder, type PlannedChange} from '../../src/domain/outlinePlan';
import {buildOutline, type BlockStatus, type OutlineBlock} from '../../src/domain/outlineModel';
import {newThinkingPage, thinkingPages} from '../../src/domain/thinkingPages';
import {homeOf} from '../../src/domain/thinkingPages';
import type {CleanupScope} from '../../src/domain/cleanupLayout';
import {getSettings} from '../../src/storage/settingsFile';
import {NOTE_PATH, state} from './fakeNote';

/**
 * The card's actions as a user starts them, on the fake note. The recordings call only these, so
 * the code behind an action can change while its recorded result stays.
 */

const review = {unread: [], pendingByPage: new Map<number, number>()};
const quiet = () => undefined;

async function outline(): Promise<{blocks: OutlineBlock[]; links: Awaited<ReturnType<typeof scanTextBoxes>>['links']}> {
  const scan = await scanTextBoxes({notePath: NOTE_PATH, currentPage: null, scope: 'wholeNote', config: getSettings().export.rules});
  return {blocks: buildOutline(scan.items, {}, {}), links: scan.links};
}

const named = (blocks: OutlineBlock[], text: string): OutlineBlock => {
  const block = blocks.find(item => item.text === text);
  if (!block) {
    throw new Error(`No textbox "${text}" on the example note.`);
  }
  return block;
};

/** A planned change with a textbox's words in place of its key. */
export type Ask = PlannedChange extends infer Change ? (Change extends {key: string} ? Change : never) : never;

export async function outlineChange(asks: Ask[]): Promise<string> {
  const {blocks} = await outline();
  const key = (text: string) => named(blocks, text).key;
  const plan = asks.map(ask =>
    ask.kind === 'move' ? {...ask, key: key(ask.key), before: ask.before === 'end' ? ask.before : key(ask.before)} : {...ask, key: key(ask.key)},
  ) as PlannedChange[];
  const planned = plannedOrder(blocks, plan);
  const check = await checkRebuild(NOTE_PATH, state.pages.length, blocks, planned, review);
  if (check.blockers.length > 0) {
    return `Blocked: ${check.blockers.map(item => `page ${item.page + 1} ${item.kind}`).join(', ')}`;
  }
  return (await applyOutlinePlan(NOTE_PATH, state.pages.length, blocks, planned, check, quiet)).message;
}

export async function cleanUp(scope: CleanupScope): Promise<string> {
  const {blocks} = await outline();
  const planned = plannedOrder(blocks, [{kind: 'cleanup', key: CLEANUP_KEY, scope}]);
  const check = await checkCleanup(NOTE_PATH, state.pages.length, blocks, planned, review);
  if (check.blockers.length > 0) {
    return `Blocked: ${check.blockers.map(item => `page ${item.page + 1} ${item.kind}`).join(', ')}`;
  }
  return `${check.note} | ${(await applyCleanup(NOTE_PATH, state.pages.length, blocks, check, quiet)).message}`;
}

export async function setStatus(text: string, status: BlockStatus): Promise<string> {
  const {statuses} = await setBlockStatus(NOTE_PATH, named((await outline()).blocks, text), status);
  return JSON.stringify(Object.values(statuses));
}

export const restore = (): Promise<string> => restoreTitles(NOTE_PATH, state.pages.length);

/** Moves a paragraph to a thinking page: a new one, or an open one by its number. */
export async function moveToThinking(text: string, onto: number | null): Promise<string> {
  const {blocks, links} = await outline();
  const block = named(blocks, text);
  const home = homeOf(blocks, block, true);
  const target = thinkingPages(blocks, links, state.pages.length).find(page => page.number === onto) ?? newThinkingPage(blocks, home, text);
  const request = {notePath: NOTE_PATH, pageCount: state.pages.length, target, source: {kind: 'paragraph' as const, block}, home};
  return (await moveToThinkingPage(request, quiet)).message;
}

export async function newThinking(about: string): Promise<string> {
  const {blocks} = await outline();
  const home = named(blocks, about);
  const request = {notePath: NOTE_PATH, pageCount: state.pages.length, target: newThinkingPage(blocks, homeOf(blocks, home, false), about), source: null, home};
  return (await moveToThinkingPage(request, quiet)).message;
}

export async function linkSection(about: string, onto: number): Promise<string> {
  const {blocks, links} = await outline();
  const target = thinkingPages(blocks, links, state.pages.length).find(page => page.number === onto);
  if (!target) {
    throw new Error(`No thinking page ${onto}.`);
  }
  const request = {notePath: NOTE_PATH, pageCount: state.pages.length, target, source: null, home: named(blocks, about)};
  return (await linkToThinkingPage(request)).message;
}

/** Writes the linked files from the note as it is. */
export async function updateFiles(): Promise<string> {
  if (!(await readLinkedNote(NOTE_PATH, state.pages.length, true))) {
    return 'No files.';
  }
  return writeResultText(await writeLinkedFiles({notePath: NOTE_PATH, pageCount: state.pages.length}));
}
