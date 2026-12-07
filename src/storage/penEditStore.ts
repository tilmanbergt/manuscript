import RNFS from 'react-native-fs';
import {PluginManager} from 'sn-plugin-lib';
import {
  buildBrokenPenEditIndexPath,
  buildPenEditDir,
  buildPenEditEntryDir,
  buildPenEditIndexPath,
  buildPenEditPendingPath,
} from '../domain/backupPaths';
import {mergePendingEntries, replayChanges, withPending, type IndexChange} from '../domain/penEditPending';
import {
  PEN_EDIT_INDEX_VERSION,
  parsePenEditIndex,
  serializePenEditIndex,
  type PenEditEntry,
  type PenEditIndex,
  type PenEditStrokeData,
} from '../domain/penEditModel';

/**
 * The pen-edit files in the plugin folder (technical-design-pen-edits.md §3.3):
 * `pen-edits/index.json` with every entry, and per entry `pen-edits/<id>/strokes.json` and
 * `picture.png`. The index is kept in memory and changed there, one change at a time; a flush
 * writes it to the file a moment later, never while a tag runs, through a temporary file renamed
 * onto it, so a crash never leaves half an index (technical-design-drawn-numbers-and-index.md §2).
 * `pending.json` holds a tag's new entry until the flush after its insert.
 */

const STROKES_FILE = 'strokes.json';
const PICTURE_FILE = 'picture.png';

let knownPluginDir: string | null = null;

async function pluginDir(): Promise<string> {
  if (knownPluginDir) {
    return knownPluginDir;
  }
  const dir = await PluginManager.getPluginDirPath();
  if (!dir) {
    throw new Error('Could not find the plugin folder.');
  }
  knownPluginDir = dir;
  return dir;
}

type Stamp = {mtime: number; size: number};

/**
 * The index the plugin works with (technical-design-drawn-numbers-and-index.md §2): read from the
 * file once per JS context, changed here, written to the file by a flush. `stamp`: the file as last
 * read or written (null: no file).
 */
let memory: {path: string; index: PenEditIndex; stamp: Stamp | null} | null = null;
/** Changes in memory not yet in the file, kept to apply again if someone else changed the file. */
let unflushed: IndexChange[] = [];
/** Entries in `pending.json`: written before their tag's insert, removed by the next flush. */
let pending: PenEditEntry[] = [];
let dirReady = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
/** While it says yes (a tag holds the host work), the flush waits. */
let flushHeld: () => boolean = () => false;

/** Changes in a row become one write after this long. */
const FLUSH_DELAY_MS = 300;
/** How often a held flush looks again. */
const FLUSH_RETRY_MS = 500;

const counts = {flushes: 0, flushMsTotal: 0, flushMsMax: 0, lastBytes: 0, flushFailures: 0, rereads: 0, pendingRecovered: 0, pendingWrites: 0};

async function fileStamp(path: string): Promise<Stamp> {
  const stat = await RNFS.stat(path);
  return {mtime: new Date(stat.mtime).getTime(), size: Number(stat.size)};
}

let queue: Promise<unknown> = Promise.resolve();

function serial<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  // The caller gets the error from `run`; this tail only keeps the queue going.
  queue = run.catch(() => undefined);
  return run;
}

/** Reads the index file. A broken file is moved aside (and logged); the result is then empty. */
async function readIndexFile(dir: string): Promise<{index: PenEditIndex; stamp: Stamp | null; warning: string | null}> {
  const path = buildPenEditIndexPath(dir);
  if (!(await RNFS.exists(path))) {
    return {index: parsePenEditIndex(null).index, stamp: null, warning: null};
  }
  const stamp = await fileStamp(path);
  const parsed = parsePenEditIndex(await RNFS.readFile(path, 'utf8'));
  if (parsed.broken) {
    const aside = buildBrokenPenEditIndexPath(dir, new Date().toISOString());
    await RNFS.moveFile(path, aside);
    console.warn('[PenEditStore] unreadable index moved aside', aside);
    return {index: parsed.index, stamp: null, warning: 'The list of pen edits could not be read and was set aside.'};
  }
  if (parsed.dropped > 0) {
    console.warn('[PenEditStore] unreadable entries dropped', parsed.dropped);
  }
  return {index: parsed.index, stamp, warning: null};
}

/** The pending entries left by a plugin that stopped before its flush. */
async function readPendingFile(dir: string): Promise<PenEditEntry[]> {
  const path = buildPenEditPendingPath(dir);
  if (!(await RNFS.exists(path))) {
    return [];
  }
  return parsePenEditIndex(await RNFS.readFile(path, 'utf8')).index.entries;
}

/** The index in memory, read from the file the first time (with any pending entries added). */
async function loadUnqueued(dir: string): Promise<{index: PenEditIndex; warning: string | null}> {
  if (memory) {
    return {index: memory.index, warning: null};
  }
  const read = await readIndexFile(dir);
  const left = await readPendingFile(dir).catch(error => {
    console.warn('[PenEditStore] pending entries not read', String(error));
    return [] as PenEditEntry[];
  });
  const merged = mergePendingEntries(read.index, left);
  memory = {path: buildPenEditIndexPath(dir), index: merged.index, stamp: read.stamp};
  if (left.length > 0) {
    // Written to the index by the next flush; the pending file goes with it.
    pending = left;
    counts.pendingRecovered += merged.added;
    unflushed.push(current => mergePendingEntries(current, left).index);
    console.log('[PenEditStore] pending entries recovered', JSON.stringify({pending: left.length, added: merged.added}));
    scheduleFlush();
  }
  return {index: memory.index, warning: read.warning};
}

/**
 * Writes the index from memory: compact JSON to a temporary file, renamed onto the index in one
 * step. When the file changed since our last read or write, it is read again and the unwritten
 * changes applied to it first.
 */
async function flushUnqueued(dir: string): Promise<void> {
  if (!memory || unflushed.length === 0) {
    return;
  }
  const start = Date.now();
  const {path} = memory;
  const now = await fileStamp(path).catch(() => null);
  const changed = now === null ? memory.stamp !== null : !memory.stamp || now.mtime !== memory.stamp.mtime || now.size !== memory.stamp.size;
  if (changed && now !== null) {
    const fresh = await readIndexFile(dir);
    memory.index = replayChanges(fresh.index, unflushed);
    counts.rereads += 1;
    console.warn('[PenEditStore] index changed outside the plugin: read again', JSON.stringify({changes: unflushed.length}));
  }
  const written = unflushed;
  const json = serializePenEditIndex({...memory.index, version: PEN_EDIT_INDEX_VERSION});
  if (!dirReady) {
    await RNFS.mkdir(buildPenEditDir(dir));
    dirReady = true;
  }
  const temp = `${path}.tmp`;
  await RNFS.writeFile(temp, json, 'utf8');
  try {
    await RNFS.moveFile(temp, path);
  } catch {
    // A file system that won't rename over an existing file: the old way.
    await RNFS.unlink(path).catch(() => undefined);
    await RNFS.moveFile(temp, path);
  }
  memory.stamp = await fileStamp(path);
  unflushed = unflushed.slice(written.length);
  if (pending.length > 0 && unflushed.length === 0) {
    pending = [];
    await RNFS.unlink(buildPenEditPendingPath(dir)).catch(() => undefined);
  }
  const ms = Date.now() - start;
  counts.flushes += 1;
  counts.flushMsTotal += ms;
  counts.flushMsMax = Math.max(counts.flushMsMax, ms);
  counts.lastBytes = json.length;
}

function scheduleFlush(delay = FLUSH_DELAY_MS): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
  }
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (flushHeld()) {
      scheduleFlush(FLUSH_RETRY_MS);
      return;
    }
    flushPenEditIndex().catch(error => {
      counts.flushFailures += 1;
      console.warn('[PenEditStore] index not written, trying again', String(error));
      scheduleFlush(FLUSH_RETRY_MS);
    });
  }, delay);
}

/** Who may hold the flush back: the host work's hold, set by the actions layer at start. */
export function setIndexFlushGate(isHeld: () => boolean): void {
  flushHeld = isHeld;
}

/** Writes the changes in memory to the file now (Write Diagnostic Data, tests of the file). */
export function flushPenEditIndex(): Promise<void> {
  return serial(async () => flushUnqueued(await pluginDir()));
}

/** The current index; `warning` is set when a broken file had to be set aside. */
export function readPenEditIndex(): Promise<{index: PenEditIndex; warning: string | null}> {
  return serial(async () => loadUnqueued(await pluginDir()));
}

/**
 * The index as it is in memory, without waiting for the store's queue: for reads that only look
 * (the Review's fingerprint and quiet check), which must not wait behind a change. Reads the file
 * (through the queue) when there is no copy yet (technical-design-review-speed.md §14).
 */
export async function peekPenEditIndex(): Promise<PenEditIndex> {
  return memory ? memory.index : (await readPenEditIndex()).index;
}

/**
 * Changes the index in memory and returns the new index; the file follows with the next flush
 * (§2.2). A change that returns the index it was given changes nothing (the page sync asks on
 * every page read).
 */
export function changePenEditIndex(change: (index: PenEditIndex) => PenEditIndex): Promise<PenEditIndex> {
  return serial(async () => {
    const {index} = await loadUnqueued(await pluginDir());
    const next = change(index);
    if (next === index || !memory) {
      return index;
    }
    memory.index = {...next, version: PEN_EDIT_INDEX_VERSION};
    unflushed.push(change);
    scheduleFlush();
    return memory.index;
  });
}

/**
 * Notes a tag's new entry in `pending.json` before its sign goes on the page (§2.3), so a plugin
 * stopped before the next flush finds it again. Best effort: a failure is logged, not thrown.
 */
export function writePendingEntry(entry: PenEditEntry): Promise<void> {
  return serial(async () => {
    const dir = await pluginDir();
    pending = withPending(pending, entry);
    try {
      if (!dirReady) {
        await RNFS.mkdir(buildPenEditDir(dir));
        dirReady = true;
      }
      await RNFS.writeFile(buildPenEditPendingPath(dir), serializePenEditIndex({version: PEN_EDIT_INDEX_VERSION, entries: pending}), 'utf8');
      counts.pendingWrites += 1;
    } catch (error) {
      console.warn('[PenEditStore] pending entry not written', String(error));
    }
  });
}

/** Takes a tag's pending entry back (its insert failed). */
export function dropPendingEntry(id: string): Promise<void> {
  return serial(async () => {
    const dir = await pluginDir();
    pending = pending.filter(entry => entry.id !== id);
    const path = buildPenEditPendingPath(dir);
    if (pending.length === 0) {
      await RNFS.unlink(path).catch(() => undefined);
    } else {
      await RNFS.writeFile(path, serializePenEditIndex({version: PEN_EDIT_INDEX_VERSION, entries: pending}), 'utf8').catch(() => undefined);
    }
  });
}

/** For Write Diagnostic Data: how the index writes went in this JS context. */
export function penEditIndexSnapshot(): Record<string, unknown> {
  return {
    ...counts,
    flushMsAverage: counts.flushes > 0 ? Math.round(counts.flushMsTotal / counts.flushes) : null,
    unflushed: unflushed.length,
    pending: pending.length,
    entries: memory?.index.entries.length ?? null,
  };
}

/**
 * Stores an entry's handwriting: the strokes, and the picture moved in from its temporary place.
 * A picture that couldn't be kept is reported with the reason, not as an error.
 */
export async function savePenEditData(
  data: PenEditStrokeData,
  temporaryPicture: string | null,
): Promise<{kept: boolean; error: string | null}> {
  const dir = buildPenEditEntryDir(await pluginDir(), data.id);
  await RNFS.mkdir(dir);
  await RNFS.writeFile(`${dir}/${STROKES_FILE}`, JSON.stringify(data), 'utf8');
  if (!temporaryPicture) {
    return {kept: false, error: 'no picture from the host'};
  }
  const source = temporaryPicture.replace(/^file:\/\//, '');
  try {
    if (!(await RNFS.exists(source))) {
      return {kept: false, error: `picture not found at ${source}`};
    }
    await RNFS.copyFile(source, `${dir}/${PICTURE_FILE}`);
    await RNFS.unlink(source).catch(() => undefined);
    return {kept: true, error: null};
  } catch (error) {
    console.warn('[PenEditStore] picture not kept', JSON.stringify({id: data.id, source, error: String(error)}));
    return {kept: false, error: String(error)};
  }
}

/** Removes an entry's stored handwriting (a tag that didn't make it onto the page). */
export async function deletePenEditData(id: string): Promise<void> {
  const dir = buildPenEditEntryDir(await pluginDir(), id);
  if (await RNFS.exists(dir)) {
    await RNFS.unlink(dir);
  }
}

/** An entry's stored strokes, or null when the file is missing or unreadable. */
export async function readPenEditStrokes(id: string): Promise<PenEditStrokeData | null> {
  try {
    const path = `${buildPenEditEntryDir(await pluginDir(), id)}/${STROKES_FILE}`;
    if (!(await RNFS.exists(path))) {
      return null;
    }
    const data = JSON.parse(await RNFS.readFile(path, 'utf8')) as PenEditStrokeData;
    return data && Array.isArray(data.strokes) ? data : null;
  } catch (error) {
    console.warn('[PenEditStore] strokes not read', JSON.stringify({id, error: String(error)}));
    return null;
  }
}

/**
 * Replaces an entry's stored strokes (Update image) and removes its picture from tag time: the
 * strokes as they are now are drawn in its place.
 */
export async function replacePenEditStrokes(data: PenEditStrokeData): Promise<void> {
  const dir = buildPenEditEntryDir(await pluginDir(), data.id);
  await RNFS.mkdir(dir);
  await RNFS.writeFile(`${dir}/${STROKES_FILE}`, JSON.stringify(data), 'utf8');
  const picture = `${dir}/${PICTURE_FILE}`;
  if (await RNFS.exists(picture)) {
    await RNFS.unlink(picture);
  }
}

/** The picture's path for an `Image` (`file://…`). */
export async function penEditPictureUri(id: string): Promise<string> {
  return `file://${buildPenEditEntryDir(await pluginDir(), id)}/${PICTURE_FILE}`;
}

/**
 * Where the host writes the lasso picture: the plugin's own folder (`pen-edits/tmp/`), the one
 * place the host may write for a plugin; the app's cache folder was refused ("no picture").
 */
export async function temporaryPicturePath(id: string): Promise<string | undefined> {
  try {
    const dir = `${buildPenEditDir(await pluginDir())}/tmp`;
    await RNFS.mkdir(dir);
    return `${dir}/${id}.png`;
  } catch (error) {
    console.warn('[PenEditStore] no folder for the picture', String(error));
    return undefined;
  }
}
