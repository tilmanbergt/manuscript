import type {Element} from 'sn-plugin-lib';
import {knownStroke, penUpRecordOn} from './penUpRecord';
import {getSettings} from '../storage/settingsFile';
import {inheritedText, upsertPenEdit, WAITING_RECOGNITION, type BracketWait, type NoteInfo, type PenEditEntry, type PenEditMark} from '../domain/penEditModel';
import {parsePenEditUserData} from '../domain/penEditTags';
import {handwritingBounds, snippetBadgeRect, snippetSign, type PenEditKind} from '../domain/penEditTags';
import {boundsOfFlatLists} from '../domain/geometry';
import type {Rect} from '../domain/textboxModel';
import {changePenEditIndex, deletePenEditData, dropPendingEntry, savePenEditData, temporaryPicturePath, writePendingEntry} from '../storage/penEditStore';
import {readLasso, type LassoSnapshot} from '../supernote/lassoRead';
import {hideLassoBox} from '../supernote/noteElements';
import {recycleByUuid} from '../supernote/sdkElements';
import {buildRecognizeRect} from '../domain/markerStrokes';
import {tagStrokesLater} from './deferredStrokeTag';
import {insertTagElements, tagUserStrokes, type TagBadge, type TagElementsResult, type TagNumber} from '../supernote/penEditElements';
import {ensurePermissions} from '../supernote/permissions';
import {beginPageWrite} from './pageWrites';
import {NO_TAG_LOG, type TagLog} from './tagStepLog';
import {markSign} from '../domain/marks/markSign';
import type {Reading} from '../domain/marks/reading';
import {BADGE_SIZE_PX, badgeNumberRect, circlePolygon, penEditNumberText} from '../domain/penEditTags';
import {logInfo, logWarn} from '../utils/log';

/**
 * Writing a sidemark - tagged handwriting beside the text - onto the page, shared by "Insertion or
 * Replacement" (`penEditTag.ts`) and "Comment or Image" (`noteTag.ts`,
 * technical-design-comments-images.md §3.1): the lasso snapshot with its picture, the strokes and
 * picture stored in the plugin folder, the wait after the lasso closes, the tag on the user's
 * strokes, the index entry, and the sign at the handwriting. The index entry is written before the
 * sign, so a sign on the page always has its entry; a sign that can't be placed takes the entry
 * back.
 */

/**
 * How long after closing the lasso the first page change waits. NOTE's reload after the lasso
 * closes took about 0.3 s on the A5 X2; builds that waited about 1 s there never crashed.
 */
export const LASSO_SETTLE_MS = 900;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Closing the lasso makes NOTE reload and redraw the page. A page change sent while it does that
 * crashed NOTE twice (a native crash in NOTE, once in the redraw, once in the change): the first
 * change waits until the redraw is surely over.
 */
export async function settleAfterLasso(lassoHiddenAt: number): Promise<void> {
  const wait = LASSO_SETTLE_MS - (Date.now() - lassoHiddenAt);
  if (wait > 0) {
    await sleep(wait);
  }
}

/** The lassoed handwriting, read and with the lasso closed; or why there is nothing to tag. */
export type SidemarkLasso =
  | {ok: true; snap: LassoSnapshot; notePath: string; page: number; lassoRect: Rect; hiddenAt: number}
  | {ok: false; empty: boolean; detail: string};

/**
 * Reads the lasso (strokes, their elements and the picture, written to the plugin folder under
 * `id`), closes it and checks the file permissions. `snap` is returned whenever it was read, so the
 * caller recycles its elements.
 */
export async function readSidemarkLasso(
  id: string,
  logModule: string,
): Promise<{lasso: SidemarkLasso; snap: LassoSnapshot | null}> {
  const snap = await readLasso({
    picturePath: await temporaryPicturePath(id),
    keepStrokeElements: true,
    // Points of strokes the pen-up record knows come from there (technical-design-pen-up-record.md §3.4).
    ...(penUpRecordOn() ? {knownStroke} : {}),
  });
  if (!snap.path || snap.page === null) {
    return {snap, lasso: {ok: false, empty: false, detail: 'Could not tell which note and page the lasso is on.'}};
  }
  if (snap.strokes.length === 0) {
    return {snap, lasso: {ok: false, empty: true, detail: ''}};
  }
  const hideStart = Date.now();
  await hideLassoBox(logModule);
  const hiddenAt = Date.now();
  snap.timingsMs.hide = hiddenAt - hideStart;
  const lassoRect = snap.rect ?? boundsOfFlatLists(snap.strokes.map(stroke => stroke.points));
  if (!lassoRect) {
    return {snap, lasso: {ok: false, empty: false, detail: 'Could not tell where the lassoed handwriting is.'}};
  }
  if (!(await ensurePermissions())) {
    return {snap, lasso: {ok: false, empty: false, detail: 'Missing permission: allow file read and write access for this plugin.'}};
  }
  return {snap, lasso: {ok: true, snap, notePath: snap.path, page: snap.page, lassoRect, hiddenAt}};
}

/** The stored strokes and picture, settled into a value at once (a failing write never goes unhandled). */
export type SidemarkStoring = Promise<{kept: boolean; error: string | null; failure: unknown}>;

/** Starts storing the lassoed strokes and picture under `id`, while the host works. */
export function storeSidemarkData(id: string, snap: LassoSnapshot): SidemarkStoring {
  return savePenEditData({version: 1, id, pageSize: snap.pageSize, strokes: snap.strokes}, snap.picture).then(
    result => ({...result, failure: null}),
    failure => ({kept: false, error: String(failure), failure: failure ?? 'write failed'}),
  );
}

/** Removes stored data that belongs to no entry (the tag didn't make it onto the page). */
export async function discardSidemarkData(id: string, storing: SidemarkStoring): Promise<void> {
  await storing;
  await deletePenEditData(id).catch(error => logWarn('Sidemark', 'stored data not removed', error));
}

/** Gives the lasso snapshot's cached elements back to the host. */
export function recycleLasso(snap: LassoSnapshot | null): void {
  recycleByUuid(snap?.strokeElements ?? []);
}

/** The sign at the handwriting: a ring with the number or "?", the pin, a bubble with "C", a frame. */
export function snippetSignElements(kind: PenEditKind, badge: Rect, number: number | null, here = false): {badges: TagBadge[]; numbers: TagNumber[]} {
  const sign = snippetSign(kind, badge, number, here);
  return {
    badges: [{role: 'snippet', points: sign.points}],
    numbers: sign.text !== null && sign.textRect && sign.textIn ? [{role: 'snippetnum', rect: sign.textRect, box: sign.textIn, text: sign.text}] : [],
  };
}

/**
 * Where the handwriting is (technical-design-bracket-text.md §6): from the lasso, or from brackets
 * found on the page. `hiddenAt`: when the lasso closed (the first change waits for NOTE's redraw);
 * null without a lasso.
 */
export type SidemarkSource = {notePath: string; page: number; rect: Rect; strokeRects: Rect[]; hiddenAt: number | null};

export function lassoSource(lasso: Extract<SidemarkLasso, {ok: true}>): SidemarkSource {
  return {notePath: lasso.notePath, page: lasso.page, rect: lasso.lassoRect, strokeRects: lasso.snap.strokeRects, hiddenAt: lasso.hiddenAt};
}

/**
 * The number at a mark (`markSign`, technical-design-mark-number-circles.md §3.2): in the user's
 * circle or the strike's loop, else in a ring the plugin draws beside the mark, clear of the text.
 */
export function markBadges(reading: Reading | null, number: number | null, pageWidth: number): {badges: TagBadge[]; numbers: TagNumber[]} {
  if (!reading) {
    return {badges: [], numbers: []};
  }
  const sign = markSign(reading, BADGE_SIZE_PX, pageWidth);
  return {
    badges: sign.ring ? [{role: 'markring', points: circlePolygon(sign.ring)}] : [],
    numbers: [{role: 'marknum', rect: badgeNumberRect(sign.numberIn, number), box: sign.numberIn, text: penEditNumberText(number)}],
  };
}

export type SidemarkWrite = {
  id: string;
  kind: PenEditKind;
  source: SidemarkSource;
  number: number | null;
  mark: PenEditMark | null;
  note?: NoteInfo;
  /** The handwriting's strokes, those of its mark (role `mark`), and brackets and sign (role `frame`). */
  strokes: Array<{element: Element; role: 'stroke' | 'mark' | 'frame'}>;
  /** More signs and numbers (at the mark). */
  extra: {badges: TagBadge[]; numbers: TagNumber[]};
  storing: SidemarkStoring;
  /** The tagging step log (technical-design-mark-number-circles.md §10). */
  log?: TagLog;
  /**
   * Insert first (technical-design-pen-up-record.md §9): the signs go on the page before the
   * strokes are tagged; the strokes are tagged once the pen rests. Only Insertion and Replacement
   * pass it, and only with the record on.
   */
  insertFirst?: boolean;
  /** Text in brackets: the sign's place, a new paragraph right here (the pin), or why it waits. */
  iconRect?: Rect;
  here?: boolean;
  bracket?: BracketWait;
};

export type SidemarkWritten =
  | {ok: true; entry: PenEditEntry; tagged: Awaited<ReturnType<typeof tagUserStrokes>>; picture: {kept: boolean; error: string | null}; placed: TagElementsResult}
  | {ok: false; detail: string};

/**
 * Tags the strokes, stores the entry, puts the signs on the page and saves. The tag goes onto the
 * user's strokes before anything is inserted: inserting renumbers the page, and the elements read
 * so far belong to this moment. Throws when the strokes couldn't be stored (without them the entry
 * could never be recognized).
 */
export async function writeSidemark(write: SidemarkWrite, step: (name: string) => void = () => undefined): Promise<SidemarkWritten> {
  const {source} = write;
  const log = write.log ?? NO_TAG_LOG;
  // The handwriting's earlier tags, before they are replaced: tagged again, a dropped or lost
  // text's recognized text and correction carry over (technical-design-review-speed.md §6.3).
  const earlierTags = write.strokes
    .filter(item => item.role === 'stroke')
    .map(item => parsePenEditUserData(item.element.userData)?.id ?? null);
  await log('settle');
  const signsFirst = write.insertFirst && penUpRecordOn();
  // Number first: the entry is built and noted in the pending file during the redraw wait.
  const preparing = signsFirst ? prepareSignsFirst(write, log) : null;
  if (source.hiddenAt !== null) {
    await settleAfterLasso(source.hiddenAt);
  }
  const prepared = preparing ? await preparing : null;
  step('settle');
  // From the first change to the save, page reads wait: between those calls the page has the
  // entry's strokes or entry without its sign (technical-design-ink-timing-probe.md §3).
  const endWrite = beginPageWrite(source.hiddenAt === null ? 'bracket' : 'sidemark');
  try {
    return prepared ? await writeSignsFirst(write, log, earlierTags, step, prepared) : await writeSidemarkHeld(write, log, earlierTags, step);
  } finally {
    endWrite();
  }
}

async function writeSidemarkHeld(
  write: SidemarkWrite,
  log: TagLog,
  earlierTags: Array<string | null>,
  step: (name: string) => void,
): Promise<SidemarkWritten> {
  const {id, kind, source, number, mark} = write;
  await log('strokes.tag', {strokes: write.strokes.filter(item => item.role === 'stroke').length, mark: write.strokes.filter(item => item.role === 'mark').length});
  const tagged = await tagUserStrokes(source.page, id, write.strokes);
  step('tagStrokes');
  await log('strokes.tagged', {tagged: tagged.tagged, error: tagged.error});
  const picture = await write.storing;
  if (picture.failure) {
    throw picture.failure instanceof Error ? picture.failure : new Error(String(picture.failure));
  }
  const entry = entryOf(write, tagged.tagged, picture);
  const badge = entry.iconRect;
  let stored = entry;
  await log('index.write', {kind, number, mark: mark?.kind ?? null, sign: badge});
  await changePenEditIndex(current => {
    const text = inheritedText(current, earlierTags, {notePath: source.notePath, page: source.page, rect: source.rect});
    stored = text ? {...entry, ...text} : entry;
    return upsertPenEdit(current, stored);
  });
  if (stored !== entry) {
    logInfo('Sidemark', 'earlier text taken over', {id, strokes: earlierTags.length});
  }
  step('stored');
  const sign = snippetSignElements(kind, badge, number, write.here);
  const placed = await insertTagElements({
    page: source.page,
    id,
    badges: [...sign.badges, ...write.extra.badges],
    numbers: [...sign.numbers, ...write.extra.numbers],
    onStep: log,
    drawn: getSettings().experimental.drawnNumbers,
    // Without a lasso NOTE's own redraw doesn't follow: a save first makes it draw the new signs.
    ...(source.hiddenAt === null ? {saveFirst: true} : {}),
  });
  step('elements');
  await log('placed', {placed: placed.placed, saved: placed.saved, retried: placed.retried, error: placed.error, insertMs: placed.insertMs, saveMs: placed.saveMs});
  if (!placed.placed) {
    // Without its sign the entry would never be found on the page again: it is taken back.
    await changePenEditIndex(current => ({...current, entries: current.entries.filter(item => item.id !== id)}));
    return {ok: false, detail: `Could not put the tag on the page (${placed.error ?? 'unknown error'}). Nothing was tagged; please try again.`};
  }
  return {ok: true, entry: stored, tagged, picture: {kept: picture.kept, error: picture.error}, placed};
}

/** The entry as the write stores it. */
function entryOf(write: SidemarkWrite, strokesTagged: boolean, picture: {kept: boolean}): PenEditEntry {
  const {id, kind, source, number, mark} = write;
  return {
    id,
    kind,
    notePath: source.notePath,
    page: source.page,
    number,
    createdAt: new Date().toISOString(),
    rect: source.rect,
    strokeRects: source.strokeRects,
    iconRect: write.iconRect ?? snippetBadgeRect(handwritingBounds(source.strokeRects, source.rect)),
    strokesTagged,
    mark,
    hasPicture: picture.kept,
    recognition: WAITING_RECOGNITION,
    correctedText: null,
    state: 'active',
    awaitingMark: null,
    edges: null,
    ...(write.here ? {placement: 'here' as const} : {}),
    ...(write.bracket ? {bracket: write.bracket} : {}),
    ...(write.note ? {note: write.note} : {}),
  };
}

/** The places of the strokes to tag later; a stroke without a rect can't be found again. */
function laterPlaces(strokes: SidemarkWrite['strokes']): Array<{rect: Rect; role: 'stroke' | 'mark' | 'frame'}> {
  return strokes.flatMap(({element, role}) => {
    const rect = buildRecognizeRect(element.recognizeResult);
    return rect ? [{rect, role}] : [];
  });
}

type SignsFirstEntry = {entry: PenEditEntry; picture: {kept: boolean; error: string | null}};

/**
 * Number first, during the redraw wait: the stored handwriting is awaited, the entry built and
 * noted in the pending file (technical-design-drawn-numbers-and-index.md §2.3). Throws when the
 * strokes couldn't be stored.
 */
async function prepareSignsFirst(write: SidemarkWrite, log: TagLog): Promise<SignsFirstEntry> {
  const picture = await write.storing;
  if (picture.failure) {
    throw picture.failure instanceof Error ? picture.failure : new Error(String(picture.failure));
  }
  const entry = entryOf(write, false, picture);
  const start = Date.now();
  await writePendingEntry(entry);
  await log('pending.written', {ms: Date.now() - start});
  return {entry, picture: {kept: picture.kept, error: picture.error}};
}

/**
 * Number first: the entry goes into the index in memory, the signs onto the page (save, insert,
 * save); the index file follows once the tag has ended, and the strokes are tagged by place once
 * the pen rests. Elements read at the tap are renumbered by the insert, so the later job reads the
 * page again instead of using them.
 */
async function writeSignsFirst(
  write: SidemarkWrite,
  log: TagLog,
  earlierTags: Array<string | null>,
  step: (name: string) => void,
  prepared: SignsFirstEntry,
): Promise<SidemarkWritten> {
  const {id, kind, source, number, mark} = write;
  const {entry, picture} = prepared;
  const badge = entry.iconRect;
  let stored = entry;
  await log('index.memory', {kind, number, mark: mark?.kind ?? null, sign: badge});
  await changePenEditIndex(current => {
    const text = inheritedText(current, earlierTags, {notePath: source.notePath, page: source.page, rect: source.rect});
    stored = text ? {...entry, ...text} : entry;
    return upsertPenEdit(current, stored);
  });
  const sign = snippetSignElements(kind, badge, number, write.here);
  const placed = await insertTagElements({
    page: source.page,
    id,
    badges: [...sign.badges, ...write.extra.badges],
    numbers: [...sign.numbers, ...write.extra.numbers],
    onStep: log,
    drawn: getSettings().experimental.drawnNumbers,
    // Without a save first NOTE sometimes didn't draw the new signs until a refresh.
    saveFirst: true,
  });
  step('elements');
  await log('placed', {placed: placed.placed, saved: placed.saved, retried: placed.retried, error: placed.error, insertMs: placed.insertMs, saveMs: placed.saveMs});
  step('stored');
  if (!placed.placed) {
    // Without its sign the entry would never be found again: it is taken back.
    await changePenEditIndex(current => ({...current, entries: current.entries.filter(item => item.id !== id)})).catch(() => undefined);
    await dropPendingEntry(id);
    return {ok: false, detail: `Could not put the tag on the page (${placed.error ?? 'unknown error'}). Nothing was tagged; please try again.`};
  }
  tagStrokesLater({id, notePath: source.notePath, page: source.page, wanted: laterPlaces(write.strokes), from: source.hiddenAt ?? Date.now()});
  await log('strokes.deferred', {strokes: write.strokes.length});
  return {ok: true, entry: stored, tagged: {tagged: false, error: 'deferred', ms: 0}, picture, placed};
}
