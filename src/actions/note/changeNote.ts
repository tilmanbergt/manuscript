import {noteAfter, pagesOfEdit, renumbersPages, type NoteEdit, type NotePages} from '../../domain/note/edit';
import {followTexts, placeKey, placesOf, type TextPlaceAt} from '../../domain/note/follow';
import {plural} from '../../domain/plural';
import {userMessage} from '../../domain/userMessage';
import {readNotePageCount} from '../../supernote/noteElements';
import {logInfo, logWarn} from '../../utils/log';
import {perfEvent, timed} from '../../utils/perf';
import type {DropItem} from '../editMarkerDrop';
import {readPages} from './noteReader';
import {knownPages, noteStamp, pagesToRead, setPageCount} from './noteStore';
import {isPartlyWritten, writeEdit, type WriteResult} from './noteWriter';
import {onShown, onWritten, planOnNote, type PlanOn} from './planContext';

/**
 * The one entry for every change of the note the card makes (technical-design-note-model.md §7, §8):
 * `commitChange` plans it, shows it at once and writes it behind, one change after the other. What the
 * screens show (`shownPages`) is the note with the changes still waiting; the note itself is held
 * in `noteStore.ts`. A change planned while others wait is planned once more on the note when its turn
 * comes, so the result is the same as if each had waited for the one before. When NOTE refuses one,
 * it and those after it are taken back and the screens show what the note holds.
 */

/** What a change comes to; `problem`: it is on the note, but not everything went well. */
export type ChangeDone = {
  message: string;
  backupPath: string | null;
  problem?: boolean;
  /** A page the message names, to go to. */
  showPage?: number;
};

export type PlannedChange = {
  /** Null: nothing of the note has to change (a status of a textbox that has its id). */
  edit: NoteEdit | null;
  /** The pages it was planned on. */
  pages: NotePages;
  /** What follows once it is written: the plugin's own lists, and the message. */
  finish: (result: WriteResult) => Promise<ChangeDone> | ChangeDone;
};

export type NoteChange = {
  notePath: string;
  plan: (on: PlanOn, onProgress: (message: string) => void) => Promise<PlannedChange>;
  /** The message when it fails without a sentence for the user. */
  failure: string;
  /** Changes no text (a status): it shows itself where it was made, and nothing has to follow it. */
  quiet?: boolean;
  /** When it is taken back, the screen it was made on opens again with it: `retry` leaves it out. */
  returned?: boolean;
  /** What happens to the marks on a page besides its text: applied, or these taken off. */
  marks?: Array<{page: number; gone: 'applied' | DropItem[]}>;
};

export type NoteEvent = {
  notePath: string;
  /** The pages it is about, by the numbers they have now; those a change waiting is also about are in `waiting`. */
  pages: number[];
  waiting: number[];
  /** Pages got other numbers: what is known by page is out of date. */
  renumbered: boolean;
  /** Changes not written yet. */
  pending: number;
  /** Where each textbox is now, by where it was shown before (`placeKey`). */
  places: Map<string, TextPlaceAt>;
} & (
  | {kind: 'shown'; change: NoteChange}
  | {kind: 'written'; change: NoteChange; done: ChangeDone}
  /**
   * `lost`: the changes taken back. `retry` makes them again, without those that are `returned`; null when none is
   * left, or when a part is on the note, so that nothing gets there twice.
   */
  | {kind: 'failed'; message: string; lost: NoteChange[]; retry: (() => Promise<void>) | null}
);

type Shown = {pages: NotePages; whole: boolean};

type Waiting = {
  change: NoteChange;
  /** The note once this change is written. */
  shown: Shown;
  pages: number[];
  renumbers: boolean;
  /** The plan, good as long as the note is the one it was made on. */
  planned: PlannedChange;
  stamp: string | null;
};

const NO_WRITE: WriteResult = {backupPath: null, takenOver: 0, note: '', linkError: null};

let waiting: Waiting[] = [];
let jobs = 0;
/** Counts the failures: a change planned on what a failure took back is planned again. */
let takenBack = 0;
let turn: Promise<unknown> = Promise.resolve();
let planning: Promise<unknown> = Promise.resolve();
const listeners = new Set<(event: NoteEvent) => void>();
const guards = new Set<() => Promise<void>>();

export function onNoteChange(listener: (event: NoteEvent) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** `guard` runs before each write and holds it up: whoever reads the note ends that first. */
export function beforeWriting(guard: () => Promise<void>): () => void {
  guards.add(guard);
  return () => guards.delete(guard);
}

const waitingOn = (notePath: string): Waiting[] => waiting.filter(item => item.change.notePath === notePath);

/** How many changes of the note are shown but not written. */
export const pendingChanges = (notePath: string): number => waitingOn(notePath).length;

/** Whether something is being written, or waits for it. */
export const isWriting = (): boolean => jobs > 0;

/** The note as the screens show it, with the changes still waiting; null unless all of it is known. */
export function shownPages(notePath: string): NotePages | null {
  const {pages, whole} = shownNow(notePath);
  return whole ? pages : null;
}

/** What is known of it by now, by page, and whether that is all of the note. */
export const shownNow = (notePath: string): Shown => waitingOn(notePath).at(-1)?.shown ?? knownPages(notePath);

/** What a change is planned on now: the note, with the changes waiting. */
export function planOnShown(notePath: string): PlanOn {
  const shown = waitingOn(notePath).at(-1)?.shown;
  if (!shown) {
    return onWritten(notePath);
  }
  const {note, pages} = onShown(notePath, shown.pages);
  return {
    note: async (plan, pagesOf) => {
      if (shown.whole) {
        return note(plan, pagesOf);
      }
      await whenWritten();
      return planOnNote(notePath, plan, pagesOf);
    },
    pages: async numbers => {
      const unknown = numbers.filter(page => !shown.pages.has(page));
      return new Map([...(await pages(numbers)), ...(await readPages(notePath, unknown))]);
    },
  };
}

/**
 * Runs work that reads or writes the note itself (an import, the linked files, a sign on the page)
 * after the changes before it, and holds up those after it.
 */
export function inOrder<T>(work: () => Promise<T>): Promise<T> {
  jobs += 1;
  const run = turn.then(work).finally(() => {
    jobs -= 1;
  });
  turn = run.catch(() => undefined);
  return run;
}

/** When everything shown is written, or taken back. */
export async function whenWritten(): Promise<void> {
  let last: Promise<unknown> | null = null;
  while (last !== turn) {
    last = turn;
    await last;
  }
}

/** Plans a change and shows it; it is written behind. Throws, with nothing changed, when it can't be planned. */
export function commitChange(change: NoteChange): Promise<void> {
  const next = planning.then(() => timed('change.shown', () => show(change), {waiting: waiting.length}));
  planning = next.catch(() => undefined);
  return next;
}

async function show(change: NoteChange): Promise<void> {
  const {notePath} = change;
  for (;;) {
    if (waitingOn(notePath).some(item => item.renumbers)) {
      // Every page number the change goes by is about to be another one.
      await whenWritten();
    }
    const round = takenBack;
    const alone = !isWriting();
    const stamp = noteStamp(notePath);
    const planned = await change.plan(planOnShown(notePath), () => undefined);
    if (round !== takenBack) {
      continue;
    }
    const before = shownNow(notePath);
    const pages = new Map([...before.pages, ...planned.pages]);
    const {edit} = planned;
    const entry: Waiting = {
      change,
      shown: {pages: edit ? noteAfter(pages, edit) : pages, whole: before.whole || knownPages(notePath).whole},
      pages: [...new Set([...(edit ? pagesOfEdit(edit) : []), ...(change.marks ?? []).map(item => item.page)])],
      renumbers: !!edit && renumbersPages(edit),
      planned,
      stamp: alone ? stamp : null,
    };
    waiting.push(entry);
    tell(notePath, {kind: 'shown', change}, entry.pages, entry.renumbers, pages);
    void inOrder(() => write(entry));
    return;
  }
}

type Told = {kind: 'shown'; change: NoteChange} | {kind: 'written'; change: NoteChange; done: ChangeDone} | {kind: 'failed'; message: string; lost: NoteChange[]; retry: (() => Promise<void>) | null};

/** Tells the screens; `before`: what they show until now. */
function tell(notePath: string, told: Told, pages: number[], renumbered: boolean, before: NotePages): void {
  const left = waitingOn(notePath);
  const now = followTexts(placesOf(before), placesOf(shownNow(notePath).pages));
  const event: NoteEvent = {
    ...told,
    notePath,
    pages,
    renumbered,
    pending: left.length,
    waiting: [...new Set(left.flatMap(item => item.pages))],
    places: new Map([...now].map(([was, place]) => [placeKey(was), place])),
  };
  listeners.forEach(listener => {
    try {
      listener(event);
    } catch (error) {
      logWarn('ChangeNote', 'listener failed', error);
    }
  });
}

/** Writes a change whose turn it is. Never throws: how it went is told to the screens. */
async function write(entry: Waiting): Promise<void> {
  if (!waiting.includes(entry)) {
    return;
  }
  const {change} = entry;
  const {notePath} = change;
  const before = () => shownNow(notePath).pages;
  try {
    const done = await writeTwice(entry);
    await readWritten(entry);
    const shown = before();
    waiting = waiting.filter(item => item !== entry);
    tell(notePath, {kind: 'written', change, done}, entry.pages, entry.renumbers, shown);
  } catch (error) {
    await readWritten(entry).catch(reason => logWarn('ChangeNote', 'note not read after a failure', reason));
    const shown = before();
    const lost = waitingOn(notePath);
    waiting = waiting.filter(item => !lost.includes(item));
    takenBack += 1;
    const partly = isPartlyWritten(error);
    logWarn('ChangeNote', 'change taken back', {partly, lost: lost.length}, error);
    perfEvent('change.failed', {partly, lost: lost.length});
    const later = lost.length - 1;
    const message = `${userMessage(error, change.failure)}${later > 0 ? ` ${plural(later, 'later change')} ${later === 1 ? 'was' : 'were'} not made either.` : ''}`;
    const again = lost.filter(item => !item.change.returned);
    const retry = async () => {
      for (const item of again) {
        await commitChange(item.change);
      }
    };
    tell(notePath, {kind: 'failed', message, lost: lost.map(item => item.change), retry: partly || again.length === 0 ? null : retry}, [...new Set(lost.flatMap(item => item.pages))], lost.some(item => item.renumbers), shown);
  }
}

/** Once more when NOTE was only busy: nothing of the change is on the note then. */
async function writeTwice({change, planned, stamp}: Waiting): Promise<ChangeDone> {
  const ready = stamp === noteStamp(change.notePath) ? planned : null;
  try {
    return await writeChange(change, () => undefined, ready);
  } catch (error) {
    if (isPartlyWritten(error) || !/\b105\b|\bbusy\b/i.test(String(error))) {
      throw error;
    }
    logInfo('ChangeNote', 'NOTE was busy, once more', String(error));
    return writeChange(change);
  }
}

/** Plans a change on the note as it is, writes it and does what follows. */
export async function writeChange(
  change: NoteChange,
  onProgress: (message: string) => void = () => undefined,
  ready: PlannedChange | null = null,
): Promise<ChangeDone> {
  const {notePath} = change;
  for (const guard of guards) {
    await guard();
  }
  const {edit, finish} = ready ?? (await change.plan(onWritten(notePath), onProgress));
  const result = edit ? await writeEdit(notePath, edit, onProgress) : NO_WRITE;
  try {
    const done = await finish(result);
    return result.note ? {...done, problem: true} : done;
  } catch (error) {
    // The note has the change by now: it isn't taken back.
    logWarn('ChangeNote', 'change not finished', error);
    return {message: userMessage(error, change.failure), backupPath: result.backupPath, problem: true};
  }
}

/** Brings what is held up to date with what was written, so the screens can show it. */
async function readWritten({change: {notePath}, shown}: Waiting): Promise<void> {
  if (shown.whole) {
    // NOTE may have accepted a page and not added it.
    setPageCount(notePath, await readNotePageCount(notePath));
  }
  await readPages(notePath, pagesToRead(notePath, shown.whole));
}

/** Tests only. */
export function clearChangesForTests(): void {
  waiting = [];
  jobs = 0;
  turn = Promise.resolve();
  planning = Promise.resolve();
  listeners.clear();
  guards.clear();
}
