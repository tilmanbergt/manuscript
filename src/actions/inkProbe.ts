/**
 * The ink timing probe (technical-design-ink-timing-probe.md §4, §5): records pen-ups and the
 * plugin's steps on one timeline, runs the timed experiments of Settings → Ink test, records every
 * real tag as a run, and looks the runs' strokes up in the page file. Everything lives in memory
 * of this JS context; Write Diagnostic Data takes a snapshot.
 */
import {
  countsOf,
  matchedByOf,
  matchStrokes,
  payloadShape,
  penUpsOf,
  pushCapped,
  runPenUps,
  strokeRows,
  type PenUp,
  type ProbeKind,
  type ProbeMark,
  type ProbeRun,
  timerGaps,
} from '../domain/inkProbe';
import {
  checkBuffer,
  existenceSamples,
  extraInside,
  fieldKinds,
  kindOf,
  looksLikeLassoTrail,
  lookUpInBuffer,
  payloadItems,
  payloadSignature,
  penUpDetailsOf,
  type BufferCheck,
  type ExistenceCheck,
  type KnownStroke,
  type PenUpDetail,
  writtenAtTap,
} from '../domain/penUpBuffer';
import type {PageSize, StoredStroke} from '../domain/penEditModel';
import {
  comparePointsWithLasso,
  lastWriteTest,
  logLifeEvent,
  logPluginStart,
  recordStrokePoints,
  strokeRecordSnapshot,
} from './inkProbeRecord';
import type {Rect} from '../domain/textboxModel';
import {storageId} from '../domain/penEditModel';
import {readPenEditIndex, readPenEditStrokes} from '../storage/penEditStore';
import {getSettings, updateSettings} from '../storage/settingsFile';
import {
  closePluginView,
  insertProbeSquare,
  nudgeProbeSquare,
  readPageOnce,
  readPageStrokes,
  readPenInfo,
  probeExistence,
  readCanHandwrite,
  readCurrentNotePath,
  readNumList,
  readProbeElements,
  type PenUpPoints,
  removeProbeElements,
  saveNote,
  showPluginView,
} from '../supernote/inkProbeCalls';
import {readNoteInfo, recycleElements} from '../supernote/noteElements';
import {addLifeHandler, addPenUpHandler, hasPenUpHandler, removeLifeHandler, removePenUpHandler} from '../supernote/penUpListener';
import {queueHostWork} from './hostWork';
import {cancelRecognition, recognizeStrokes} from '../supernote/strokeRecognition';

const MAX_PEN_UPS = 1000;
const MAX_MARKS = 2000;
const MAX_RUNS = 20;
/** A run's length, the pause between its calls, and the waits around it. */
export const RUN_MS = 30_000;
const CALL_EVERY_MS = 3000;
/** After a run (or a real tag) ends, before the page file is read. */
const AUDIT_DELAY_MS = 3000;
/** A real tag's run goes on this long after its last step: NOTE reloads the page after the save. */
const TAG_TAIL_MS = 3000;

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * W6's wait: a short timer. Meant to resolve once the pen rests; on the device timers stall while
 * the plugin view is closed and fire once it opens (technical-design-ink-timing-probe.md §10, §11).
 */
const PEN_REST_TIMER_MS = 100;
const penRests = () => sleep(PEN_REST_TIMER_MS);

const penUps: PenUp[] = [];
let penUpsDropped = 0;
const marks: ProbeMark[] = [];
let marksDropped = 0;
const runs: ProbeRun[] = [];
const runNotes = new Map<string, string>();
let shape: ReturnType<typeof payloadShape> | null = null;
let listeningSince: number | null = null;
let activeRun: ProbeRun | null = null;
/** R2: the recognition in flight, so a pen-up can cancel it. */
let inFlight: {done: Promise<unknown>} | null = null;
const tagRuns = new Map<string, ProbeRun>();

// ---- round 2: what the host tells the plugin (technical-design-ink-timing-probe.md §11) ------

const MAX_DETAILS = 1000;
const MAX_SAMPLES_PER_KIND = 3;
const MAX_HOST_EVENTS = 200;
const MAX_POINT_READS = 60;
const MAX_BUFFER_CHECKS = 10;
/** At most one points read and one pen-info read in this time, started by a pen-up. */
const HOST_READ_EVERY_MS = 5000;
const HOST_BEAT_MS = 1000;
const HOST_STALL_MS = 1500;

const details: PenUpDetail[] = [];
/** The first payload elements of each kind, as field kinds. */
const samples = new Map<string, {count: number; first: Array<Record<string, string>>}>();
const lifeEvents: Array<{at: number; state: number | null; kind: string}> = [];
const stalls: Array<{at: number; ms: number}> = [];
const pointReads: Array<PenUpPoints & {at: number}> = [];
const penInfos: Array<{at: number; reason: string; info: string | null; canHandwrite: string | null; error: string | null}> = [];
const bufferChecks: Array<BufferCheck & {existence?: ExistenceCheck}> = [];
/** A tag's mark and first lasso strokes, for the existence check once it ended. */
const tagStrokes = new Map<string, {mark: KnownStroke[]; lasso: KnownStroke[]}>();
const MAX_TAG_LASSO_SAMPLES = 3;
let lastPointReadAt = 0;
let lastPenInfoAt = 0;
let lastPenInfoText: string | null = null;
let hostBeat: ReturnType<typeof setInterval> | null = null;
/**
 * Is a stroke on the page the moment its pen-up arrives? Its number looked up in the page's
 * element numbers right away, and again at the next such read (§11).
 */
type Freshness = {at: number; page: number; num: number; ms: number; inList: boolean | null; error: string | null; later?: {afterMs: number; inList: boolean | null}};
const freshness: Freshness[] = [];
/** Each pen-up's `canHandwrite` right after it, and how long that took. */
const handwriteChecks: Array<{at: number; uuid: string | null; thickness: number | null; canHandwrite: boolean | null; ms: number; lasso: boolean}> = [];
let cachedNotePath: string | null = null;
let lastBeatAt = 0;

// ---- what the card shows -------------------------------------------------------------------

let resultRunId: string | null = null;
/** True when the card was opened only to show the result: closing it closes the plugin view. */
let resultAutoShown = false;
let busyText: string | null = null;
const listeners = new Set<() => void>();

function changed(): void {
  Array.from(listeners).forEach(listener => listener());
}

export function subscribeInkProbe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The run whose result card App shows: a run with the card closed has ended. */
export function getProbeResultRun(): {run: ProbeRun; autoShown: boolean} | null {
  const run = resultRunId ? runs.find(item => item.id === resultRunId) : undefined;
  return run ? {run, autoShown: resultAutoShown} : null;
}

export function clearProbeResult(): void {
  resultRunId = null;
  resultAutoShown = false;
  changed();
}

export function findProbeRun(runId: string): ProbeRun | null {
  return runs.find(run => run.id === runId) ?? null;
}

/** "Running W3 … 12 s left" while a run is going, else null. */
export function probeBusyText(): string | null {
  return busyText;
}

export function probeRuns(): ProbeRun[] {
  return [...runs].reverse();
}

export function isRecording(): boolean {
  return getSettings().diagnostics.penTimeline;
}

// ---- recording ----------------------------------------------------------------------------

function onPenUp(payload: unknown, at: number): void {
  if (!shape) {
    shape = payloadShape(payload);
  }
  for (const record of penUpsOf(payload, at)) {
    penUpsDropped += pushCapped(penUps, record, MAX_PEN_UPS);
  }
  recordHostDetail(payload, at);
  drive();
  if (activeRun?.kind === 'R2' && inFlight) {
    const flying = inFlight;
    inFlight = null;
    const run = activeRun;
    cancelRecognition()
      .then(() => flying.done)
      .then(() => run.cancelMs.push(Date.now() - at))
      .catch(() => undefined);
  }
}

/** The probe's key with the shared pen-up and life listeners. */
const PROBE_KEY = 'inkProbe';

/** Registers or removes the pen-up listener to match the setting (at start and on every change). */
export function applyPenTimelineSetting(): void {
  if (isRecording()) {
    if (!hasPenUpHandler(PROBE_KEY) && addPenUpHandler(PROBE_KEY, onPenUp)) {
      listeningSince = Date.now();
      console.log('[InkProbe] recording pen-ups');
    }
    startHostRecording();
    logPluginStart();
  } else if (hasPenUpHandler(PROBE_KEY)) {
    removePenUpHandler(PROBE_KEY);
    listeningSince = null;
    console.log('[InkProbe] stopped recording pen-ups');
    stopHostRecording();
  }
}

// ---- round 2 recording --------------------------------------------------------------------

function startHostRecording(): void {
  addLifeHandler(PROBE_KEY, onLife);
  if (!hostBeat) {
    lastBeatAt = Date.now();
    // A stall of the plugin's timers shows as a late beat (§11): it goes on the timeline.
    hostBeat = setInterval(() => {
      const now = Date.now();
      const silent = now - lastBeatAt;
      if (silent > HOST_STALL_MS) {
        pushCapped(stalls, {at: lastBeatAt, ms: silent}, MAX_HOST_EVENTS);
        probeMark('host', 'timers.stalled', {ms: silent});
      }
      lastBeatAt = now;
    }, HOST_BEAT_MS);
  }
}

function stopHostRecording(): void {
  removeLifeHandler(PROBE_KEY);
  if (hostBeat) {
    clearInterval(hostBeat);
    hostBeat = null;
  }
}

function onLife(message: unknown, at: number): void {
  const raw = message && typeof message === 'object' ? (message as Record<string, unknown>) : null;
  const value = typeof message === 'number' ? message : raw ? raw.state ?? raw.status ?? raw.type ?? raw.event : null;
  const state = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : null;
  pushCapped(lifeEvents, {at, state, kind: kindOf(message)}, MAX_HOST_EVENTS);
  // Another note may be open now.
  cachedNotePath = null;
  probeMark('host', `life:${state ?? '?'}`);
  logLifeEvent(state);
  queueHostWork('probe.penInfo', () => notePenInfo(`life:${state ?? '?'}`));
}

/** Pen info, kept only when it changed; `reason` says what asked for it. */
async function notePenInfo(reason: string): Promise<void> {
  lastPenInfoAt = Date.now();
  const read = await readPenInfo();
  const text = `${read.info}|${read.canHandwrite}|${read.error}`;
  if (text === lastPenInfoText) {
    return;
  }
  lastPenInfoText = text;
  pushCapped(penInfos, {at: Date.now(), reason, ...read}, MAX_HOST_EVENTS);
}

/** A pen-up's extra fields, the payload's kinds, and now and then its points and the pen info. */
function recordHostDetail(payload: unknown, at: number): void {
  for (const detail of penUpDetailsOf(payload, at)) {
    pushCapped(details, detail, MAX_DETAILS);
  }
  for (const item of payloadItems(payload)) {
    const signature = payloadSignature(item);
    const sample = samples.get(signature) ?? {count: 0, first: []};
    sample.count += 1;
    if (sample.first.length < MAX_SAMPLES_PER_KIND) {
      sample.first.push(fieldKinds(item));
    }
    samples.set(signature, sample);
  }
  if (at - lastPenInfoAt >= HOST_READ_EVERY_MS) {
    lastPenInfoAt = at;
    queueHostWork('probe.penInfo', () => notePenInfo('penUp'));
  }
  const newest = penUpsOf(payload, at)[0];
  if (newest) {
    const detail = penUpDetailsOf(payload, at)[0];
    const stroke = payloadItems(payload)[0]?.stroke as Record<string, unknown> | undefined;
    const pen = {
      thickness: detail?.thickness ?? null,
      maxX: detail?.maxX ?? null,
      maxY: detail?.maxY ?? null,
      penColor: typeof stroke?.penColor === 'number' ? stroke.penColor : null,
      penType: typeof stroke?.penType === 'number' ? stroke.penType : null,
    };
    queueHostWork('probe.handwrite', () => checkHandwrite(newest, pen));
  }
  if (newest?.uuid && at - lastPointReadAt >= HOST_READ_EVERY_MS) {
    if (newest.page !== null && newest.numInPage !== null) {
      const {page, numInPage} = newest;
      queueHostWork('probe.freshness', () => checkFreshness(page, numInPage, at));
    }
    lastPointReadAt = at;
  }
}

/** `canHandwrite` right after a pen-up; a lasso trail is marked in the buffer (§11). */
async function checkHandwrite(
  penUp: PenUp,
  pen: {thickness: number | null; maxX: number | null; maxY: number | null; penColor: number | null; penType: number | null},
): Promise<void> {
  const {thickness} = pen;
  const start = Date.now();
  const canHandwrite = await readCanHandwrite();
  const lasso = looksLikeLassoTrail(thickness, canHandwrite);
  if (!lasso) {
    // Its points now, while the user writes on: a tag then needs no point reads (§12).
    recordStrokePoints({...penUp, ...pen});
  }
  if (lasso) {
    const record = penUps.find(item => item.uuid === penUp.uuid && item.at === penUp.at);
    if (record) {
      record.lasso = true;
    }
  }
  pushCapped(handwriteChecks, {at: penUp.at, uuid: penUp.uuid, thickness, canHandwrite, ms: Date.now() - start, lasso}, MAX_DETAILS);
}

/** Is the new stroke's number in the page's list right away? And the previous one's, by now? */
async function checkFreshness(page: number, num: number, at: number): Promise<void> {
  cachedNotePath = cachedNotePath ?? (await readCurrentNotePath());
  if (!cachedNotePath) {
    return;
  }
  const read = await readNumList(cachedNotePath, page);
  const nums = read.nums ? new Set(read.nums) : null;
  const previous = freshness[freshness.length - 1];
  if (previous && !previous.later && previous.page === page) {
    previous.later = {afterMs: at - previous.at, inList: nums ? nums.has(previous.num) : null};
  }
  pushCapped(freshness, {at, page, num, ms: read.ms, inList: nums ? nums.has(num) : null, error: read.error}, MAX_POINT_READS);
}

/** A lasso or look-back stroke as the buffer compares it. */
export function knownStroke(uuid: unknown, numInPage: unknown, rect: Rect | null): KnownStroke {
  return {uuid: typeof uuid === 'string' ? uuid : null, numInPage: typeof numInPage === 'number' ? numInPage : null, rect};
}

/** Strokes written in this window before the tap count for "did the lasso write the page". */
const WRITTEN_WINDOW_MS = 120_000;

/** Does the written note already list the strokes written just before the tap? (§12) */
async function checkWrittenAtTap(run: ProbeRun, page: number): Promise<void> {
  cachedNotePath = cachedNotePath ?? (await readCurrentNotePath());
  if (!cachedNotePath) {
    return;
  }
  const read = await readNumList(cachedNotePath, page);
  const counts = writtenAtTap(penUps, page, read.nums ?? [], run.startedAt, WRITTEN_WINDOW_MS);
  run.buffer = {...run.buffer, written: {...counts, ms: read.ms, error: read.error}};
  changed();
}

/** At a tag's lasso read: its strokes looked up in the buffer (§11, idea 1). */
export function probeLassoAgainstBuffer(
  id: string,
  page: number,
  strokes: KnownStroke[],
  lassoRect: Rect | null,
  readMs: number,
  parts: Record<string, number> = {},
  lasso: {nums: number[]; rects: Rect[]; strokes: StoredStroke[]; pageSize: PageSize | null} | null = null,
): void {
  if (!isRecording()) {
    return;
  }
  const run = tagRuns.get(id);
  if (!run) {
    return;
  }
  void notePenInfo('tag');
  const found = lookUpInBuffer(strokes, penUps, page);
  run.buffer = {
    ...run.buffer,
    lasso: {...found, extraInside: lassoRect ? extraInside(lassoRect, strokes, penUps, page) : 0, readMs, parts},
    points: lasso ? comparePointsWithLasso(page, lasso, lasso.pageSize) : null,
  };
  void checkWrittenAtTap(run, page);
  tagStrokes.set(id, {mark: tagStrokes.get(id)?.mark ?? [], lasso: strokes.slice(0, MAX_TAG_LASSO_SAMPLES)});
}

/** After a tag's look-back: the mark's strokes looked up in the buffer. */
export function probeMarkAgainstBuffer(id: string, page: number, strokes: KnownStroke[], readMs: number): void {
  if (!isRecording()) {
    return;
  }
  const run = tagRuns.get(id);
  if (!run) {
    return;
  }
  run.buffer = {...run.buffer, mark: {...lookUpInBuffer(strokes, penUps, page), readMs}};
  tagStrokes.set(id, {lasso: tagStrokes.get(id)?.lasso ?? [], mark: strokes});
}

/** "Check buffer": the current page's strokes against the buffer; an error text when it fails. */
export async function checkBufferAgainstPage(): Promise<BufferCheck | string> {
  try {
    const info = await readNoteInfo();
    const strokes = await readPageStrokes(info.notePath, info.currentPage);
    const check: BufferCheck & {existence?: ExistenceCheck} = checkBuffer(penUps, info.currentPage, strokes, Date.now());
    // Which cheap read tells a stroke still there from one that's gone, and how fast (§11).
    const picked = existenceSamples(penUps, info.currentPage, strokes);
    const asked = [...picked.present, ...picked.gone];
    if (asked.length > 0) {
      check.existence = {
        at: Date.now(),
        expected: [...picked.present.map(() => 'present' as const), ...picked.gone.map(() => 'absent' as const)],
        probes: await probeExistence(info.notePath, info.currentPage, asked),
      };
    }
    pushCapped(bufferChecks, check, MAX_BUFFER_CHECKS);
    changed();
    return check;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function latestBufferCheck(): (BufferCheck & {existence?: ExistenceCheck}) | null {
  return bufferChecks[bufferChecks.length - 1] ?? null;
}

/** "Life events 4 · timer stalls 3 · pen infos 2 · point reads 6" for the settings tab. */
export function hostRecordingLine(): string {
  const record = strokeRecordSnapshot();
  return `Pen-ups ${penUps.length} · life events ${lifeEvents.length} · timer stalls ${stalls.length} · points kept ${record.kept} (avg ${record.readMsAverage ?? '–'} ms, max ${record.readMsMax} ms, failed ${record.readErrors})`;
}

/** Ink test setting: save right before a tag's insert (§12). */
export function setSaveBeforeInsert(on: boolean): void {
  updateSettings(current => ({...current, diagnostics: {...current.diagnostics, saveBeforeInsert: on}}));
  changed();
}

export function isSavingBeforeInsert(): boolean {
  return getSettings().diagnostics.saveBeforeInsert;
}

/** Tells the card that a write test finished. */
export function probeChanged(): void {
  changed();
}

export function setPenTimeline(on: boolean): void {
  updateSettings(current => ({...current, diagnostics: {...current.diagnostics, penTimeline: on}}));
  applyPenTimelineSetting();
  changed();
}

/** A step on the timeline; nothing while recording is off. */
export function probeMark(source: string, name: string, extra: Omit<ProbeMark, 'at' | 'source' | 'name'> = {}): void {
  if (!isRecording()) {
    return;
  }
  marksDropped += pushCapped(marks, {at: Date.now(), source, name, ...extra}, MAX_MARKS);
}

function addRun(run: ProbeRun): void {
  pushCapped(runs, run, MAX_RUNS);
  changed();
}

// ---- real tags (W5) -----------------------------------------------------------------------

/**
 * Each step of a lasso action that writes onto the page (`actions/tagStepLog.ts`): a mark, and the
 * run W5 from its `start` to its `end`.
 */
export function probeTagStep(id: string, step: string, data?: Record<string, unknown>): void {
  if (!isRecording()) {
    return;
  }
  probeMark(`tag:${id}`, step);
  if (step === 'start') {
    const run = newRun('W5', false);
    run.id = `tag-${id}`;
    tagRuns.set(id, run);
    addRun(run);
    return;
  }
  const run = tagRuns.get(id);
  if (!run) {
    return;
  }
  if (run.page === null && typeof data?.page === 'number') {
    run.page = data.page;
  }
  if (step === 'end') {
    tagRuns.delete(id);
    void timeExistenceAfterTag(id, run);
    run.endedAt = Date.now() + TAG_TAIL_MS;
    sleep(TAG_TAIL_MS + AUDIT_DELAY_MS)
      .then(() => auditRun(run))
      .catch(error => console.warn('[InkProbe] tag run not audited', String(error)));
  }
}

/**
 * Right after a tag ended: the existence check timed on its mark and first lasso strokes (§11).
 * After the end, so the tag's own timings stay as they are; the numbers may have shifted by then.
 */
async function timeExistenceAfterTag(id: string, run: ProbeRun): Promise<void> {
  const strokes = tagStrokes.get(id);
  tagStrokes.delete(id);
  const asked = strokes ? [...strokes.mark, ...strokes.lasso] : [];
  if (asked.length === 0) {
    return;
  }
  try {
    const {notePath, page} = await runNote(run);
    run.existence = {at: Date.now(), expected: null, probes: await probeExistence(notePath, page, asked)};
    changed();
  } catch (error) {
    console.warn('[InkProbe] existence check after tag failed', String(error));
  }
}

// ---- timed runs ---------------------------------------------------------------------------

function newRun(kind: ProbeKind, cardOpen: boolean): ProbeRun {
  return {
    id: `${kind}-${Date.now().toString(36)}`,
    kind,
    cardOpen,
    page: null,
    startedAt: Date.now(),
    endedAt: null,
    calls: 0,
    failedCalls: 0,
    cancelMs: [],
    rows: [],
    counts: null,
  };
}

/** One call of a run, between its start and end marks. */
async function call(run: ProbeRun, name: string, work: () => Promise<string | null>): Promise<void> {
  const source = `run:${run.id}`;
  probeMark(source, `${name}.start`);
  const start = Date.now();
  let error: string | null;
  try {
    error = await work();
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  }
  probeMark(source, `${name}.end`, {ok: error === null, error, ms: Date.now() - start});
  run.calls += 1;
  if (error) {
    run.failedCalls += 1;
    console.warn('[InkProbe] call failed', JSON.stringify({run: run.id, name, error}));
  }
}

type Prepared = {
  /** One step of the run's work. */
  tick: (step: number) => Promise<void>;
  /** Back to back (recognition) instead of every 3 s. */
  continuous: boolean;
  cleanUp: () => Promise<void>;
};

/** What each kind does on its page; throws with a message for the card when it can't run. */
async function prepare(run: ProbeRun, notePath: string, page: number): Promise<Prepared> {
  const none = async () => undefined;
  switch (run.kind) {
    case 'W0':
      return {tick: none, continuous: false, cleanUp: none};
    case 'W1': {
      const inserted = (await insertProbeSquare(page, run.id)) ?? (await saveNote());
      if (inserted) {
        throw new Error(`The test element could not be put on the page (${inserted}).`);
      }
      const probes = await readProbeElements(notePath, page);
      const element = probes[probes.length - 1];
      if (!element) {
        throw new Error('The test element could not be read back from the page.');
      }
      return {
        tick: step => call(run, 'modify', () => nudgeProbeSquare(element, page, step)),
        continuous: false,
        cleanUp: async () => {
          await recycleElements(probes);
          await removeAfterRun(notePath, page);
        },
      };
    }
    case 'W2':
      return {
        tick: step => call(run, 'insert', () => insertProbeSquare(page, run.id, (step % 4) * 3)),
        continuous: false,
        cleanUp: () => removeAfterRun(notePath, page),
      };
    case 'W6':
      // As W2, but each insert first waits for a short timer, which NOTE holds back while the pen
      // writes (§9): the insert lands in a writing pause (technical-design-ink-timing-probe.md §10).
      return {
        tick: async step => {
          const waitStart = Date.now();
          await call(run, 'wait', async () => {
            await penRests();
            return null;
          });
          run.waitMs = [...(run.waitMs ?? []), Date.now() - waitStart];
          await call(run, 'insert', () => insertProbeSquare(page, run.id, (step % 4) * 3));
        },
        continuous: false,
        cleanUp: () => removeAfterRun(notePath, page),
      };
    case 'W3':
      return {tick: () => call(run, 'save', saveNote), continuous: false, cleanUp: none};
    case 'W4':
      return {tick: () => call(run, 'read', () => readPageOnce(notePath, page)), continuous: false, cleanUp: none};
    case 'R1':
    case 'R2': {
      const {index} = await readPenEditIndex();
      const entry = index.entries
        .filter(item => item.state === 'active' && item.notePath === notePath && item.page === page)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      const data = entry ? await readPenEditStrokes(storageId(entry)) : null;
      if (!entry || !data || data.strokes.length === 0) {
        throw new Error('Tag a longer handwritten text on this page first: the run recognizes the newest one.');
      }
      return {
        tick: () =>
          call(run, 'recognize', async () => {
            const done = recognizeStrokes(data.strokes, data.pageSize, page);
            inFlight = {done};
            const result = await done;
            inFlight = null;
            return result.error;
          }),
        continuous: true,
        cleanUp: none,
      };
    }
    case 'W5':
      throw new Error('A real tag is recorded by tagging, not started here.');
  }
}

async function removeAfterRun(notePath: string, page: number): Promise<void> {
  const removed = await removeProbeElements(notePath, page);
  if (removed.error) {
    console.warn('[InkProbe] test elements not removed', JSON.stringify(removed));
  }
}

/**
 * Starts a run on the open note's current page; resolves once it is prepared (an error text when it
 * can't run). The run itself goes on in the background; with the card closed it shows the card
 * again with the result.
 */
export async function startProbeRun(kind: ProbeKind, options: {keepCardOpen: boolean}): Promise<string | null> {
  if (activeRun) {
    return 'A run is already going.';
  }
  if (!isRecording()) {
    return 'Switch on "Record pen timeline" first.';
  }
  const run = newRun(kind, options.keepCardOpen);
  let notePath: string;
  let prepared: Prepared;
  try {
    const info = await readNoteInfo();
    notePath = info.notePath;
    run.page = info.currentPage;
    prepared = await prepare(run, notePath, info.currentPage);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  activeRun = run;
  runNotes.set(run.id, notePath);
  addRun(run);
  void execute(run, prepared, options.keepCardOpen);
  return null;
}

/**
 * A run in progress. NOTE stops the plugin's timers while the pen writes (they fire again a few
 * seconds after the last stroke; device finding, technical-design-ink-timing-probe.md §9), but
 * pen-ups still arrive. So the run is driven by both: every pen-up and every timer beat asks for
 * the next call, which starts once the last one returned and `CALL_EVERY_MS` have passed (at once
 * for recognition). A heartbeat records when the timers stalled.
 */
type Driving = {
  run: ProbeRun;
  prepared: Prepared;
  keepCardOpen: boolean;
  end: number;
  step: number;
  lastCallAt: number;
  inFlight: boolean;
  beats: number[];
  timer: ReturnType<typeof setInterval> | null;
  finished: boolean;
};

let driving: Driving | null = null;

/** Beat of the run's timer; its stalls are the device finding the result shows. */
const HEARTBEAT_MS = 500;

function drive(): void {
  const current = driving;
  if (!current || current.finished || current.inFlight) {
    return;
  }
  const now = Date.now();
  if (now >= current.end) {
    void finishRun(current);
    return;
  }
  if (!current.prepared.continuous && now - current.lastCallAt < CALL_EVERY_MS) {
    return;
  }
  current.inFlight = true;
  current.lastCallAt = now;
  const step = current.step;
  current.step += 1;
  busyText = `${current.run.kind} running · ${Math.ceil((current.end - now) / 1000)} s left`;
  changed();
  current.prepared
    .tick(step)
    .catch(error => console.warn('[InkProbe] step failed', String(error)))
    .finally(() => {
      current.inFlight = false;
      // Also ends a run whose last call outlasted its 30 s (W6 waits for a writing pause).
      drive();
    });
}

async function execute(run: ProbeRun, prepared: Prepared, keepCardOpen: boolean): Promise<void> {
  if (!keepCardOpen) {
    await closePluginView();
  }
  run.startedAt = Date.now();
  probeMark(`run:${run.id}`, 'run');
  const current: Driving = {
    run,
    prepared,
    keepCardOpen,
    end: run.startedAt + RUN_MS,
    step: 0,
    // The first call comes one interval after the start, so the pen is down by then.
    lastCallAt: run.startedAt,
    inFlight: false,
    beats: [],
    timer: null,
    finished: false,
  };
  driving = current;
  current.timer = setInterval(() => {
    current.beats.push(Date.now());
    drive();
  }, HEARTBEAT_MS);
  busyText = `${run.kind} running`;
  changed();
}

async function finishRun(current: Driving): Promise<void> {
  if (current.finished) {
    return;
  }
  current.finished = true;
  if (current.timer) {
    clearInterval(current.timer);
  }
  if (driving === current) {
    driving = null;
  }
  const {run, prepared, keepCardOpen} = current;
  inFlight = null;
  probeMark(`run:${run.id}`, 'finish');
  run.endedAt = Date.now();
  run.timerGaps = timerGaps(current.beats, run.startedAt, run.endedAt);
  busyText = 'Checking the page…';
  changed();
  // The clean-up deletes and saves: like an insert it can swallow strokes, so it waits until the
  // pen rests (§10); the result is read after it.
  await penRests();
  await prepared.cleanUp().catch(error => console.warn('[InkProbe] clean up failed', String(error)));
  await auditRun(run);
  activeRun = null;
  busyText = null;
  if (!keepCardOpen) {
    resultRunId = run.id;
    resultAutoShown = true;
  }
  changed();
  if (!keepCardOpen) {
    await showPluginView();
  }
}

// ---- audit --------------------------------------------------------------------------------

async function runNote(run: ProbeRun): Promise<{notePath: string; page: number}> {
  const known = runNotes.get(run.id);
  if (known && run.page !== null) {
    return {notePath: known, page: run.page};
  }
  const info = await readNoteInfo();
  run.page = run.page ?? info.currentPage;
  runNotes.set(run.id, known ?? info.notePath);
  return {notePath: known ?? info.notePath, page: run.page};
}

/** Reads the run's page file once and fills in its strokes' fates. */
async function auditRun(run: ProbeRun): Promise<void> {
  try {
    const {notePath, page} = await runNote(run);
    const strokes = await readPageStrokes(notePath, page);
    run.rows = strokeRows(run, penUps, marks, strokes);
    run.counts = countsOf(run.rows.map(row => row.fate));
    run.matchedBy = matchedByOf(run.rows);
    run.auditError = null;
  } catch (error) {
    run.auditError = error instanceof Error ? error.message : String(error);
  }
  console.log('[InkProbe] run', JSON.stringify({id: run.id, kind: run.kind, counts: run.counts, calls: run.calls, failed: run.failedCalls}));
  changed();
}

/** "Check again" (after a page flip): the same strokes looked up in the file once more. */
export async function checkRunAgain(runId: string): Promise<void> {
  const run = runs.find(item => item.id === runId);
  if (!run) {
    return;
  }
  try {
    const {notePath, page} = await runNote(run);
    const strokes = await readPageStrokes(notePath, page);
    const fates = matchStrokes(runPenUps(run, penUps), strokes);
    run.rows = run.rows.map((row, index) => ({...row, fateAgain: fates[index] ?? 'unknown'}));
    run.countsAgain = countsOf(fates);
  } catch (error) {
    run.auditError = error instanceof Error ? error.message : String(error);
  }
  changed();
}

// ---- report -------------------------------------------------------------------------------

/** The probe's part of Write Diagnostic Data; times are epoch milliseconds. */
export function inkProbeSnapshot(): Record<string, unknown> {
  return {
    recording: isRecording(),
    listeningSince: listeningSince ? new Date(listeningSince).toISOString() : null,
    payloadShape: shape,
    penUps: {entries: penUps, droppedCount: penUpsDropped},
    marks: {entries: marks, droppedCount: marksDropped},
    runs,
    round2: {
      details: {entries: details},
      payloadKinds: Object.fromEntries(samples),
      lifeEvents,
      timerStalls: stalls,
      pointReads,
      freshness,
      handwriteChecks,
      penInfos,
      bufferChecks,
      record: strokeRecordSnapshot(),
      writeTest: lastWriteTest(),
    },
  };
}
