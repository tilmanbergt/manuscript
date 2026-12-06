/**
 * The pen-up record in the plugin (technical-design-pen-up-record.md §3.3): notes every stroke the
 * user writes at its pen-up and reads its points afterwards, one request at a time on the host
 * queue, paused while a tag runs. Runs while Settings → Ink test → Fast lasso read is on.
 */
import {buildRecognizeRect} from '../domain/markerStrokes';
import type {PageSize, StoredStroke} from '../domain/penEditModel';
import {payloadItems, type XY} from '../domain/penUpBuffer';
import {kindOf, pagePointsOf, PenUpRecord, storedStrokeOf, type RecordEntry} from '../domain/penUpRecord';
import type {Rect} from '../domain/textboxModel';
import {getSettings} from '../storage/settingsFile';
import {addLifeHandler, addPenUpHandler, hasPenUpHandler, removeLifeHandler, removePenUpHandler} from '../supernote/penUpListener';
import {readCurrentNotePath, readPenUpStroke} from '../supernote/penUpStrokeRead';
import {queueHostWork} from './hostWork';

const KEY = 'penUpRecord';

const record = new PenUpRecord();
let notePath: string | null = null;
let since: number | null = null;
let lastPenUpAt = 0;

const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export function penUpRecordOn(): boolean {
  return getSettings().experimental.penUpRecord;
}

/** Starts or stops the record to match the setting (at start and on every change). */
export function applyPenUpRecordSetting(): void {
  if (penUpRecordOn()) {
    if (!hasPenUpHandler(KEY) && addPenUpHandler(KEY, onPenUp)) {
      since = Date.now();
      addLifeHandler(KEY, () => {
        // Another note may be open now: the next read asks again.
        notePath = null;
      });
      console.log('[PenUpRecord] recording');
    }
  } else if (hasPenUpHandler(KEY)) {
    removePenUpHandler(KEY);
    removeLifeHandler(KEY);
    since = null;
    console.log('[PenUpRecord] stopped');
  }
}

function onPenUp(payload: unknown, at: number): void {
  lastPenUpAt = at;
  for (const item of payloadItems(payload)) {
    const page = num(item.pageNum);
    const number = num(item.numInPage);
    if (page === null || number === null) {
      continue;
    }
    const stroke = item.stroke && typeof item.stroke === 'object' ? (item.stroke as Record<string, unknown>) : {};
    const type = num(item.type);
    const thickness = num(item.thickness);
    const entry: RecordEntry = {
      at,
      notePath: notePath ?? '',
      page,
      num: number,
      rect: buildRecognizeRect(item.recognizeResult) ?? null,
      kind: kindOf(type, thickness),
      thickness,
      penColor: num(stroke.penColor),
      penType: num(stroke.penType),
      layerNum: num(item.layerNum),
      maxX: num(item.maxX),
      maxY: num(item.maxY),
      points: null,
      pressures: null,
      error: null,
    };
    record.add(entry);
    const uuid = typeof item.uuid === 'string' ? item.uuid : null;
    queueHostWork('record.points', async () => {
      notePath = notePath ?? (await readCurrentNotePath());
      entry.notePath = notePath ?? '';
      // Lasso trails and shapes keep no points: only pen strokes are ever taken from the record.
      if (entry.kind === 'stroke' && uuid) {
        record.setPoints(at, number, await readPenUpStroke(uuid));
      }
    });
  }
}

/** When the pen last lifted (0: not since the record started); the pen-rest signal. */
export function lastPenUp(): number {
  return lastPenUpAt;
}

/** For the lasso read: the stroke from the record when note, page, number and place match. */
export function knownStroke(path: string, page: number, number: number, rect: Rect, size: PageSize | null): StoredStroke | null {
  const entry = size ? record.find(path, page, number, rect) : null;
  const stored = entry && entry.kind === 'stroke' && size ? storedStrokeOf(entry, size) : null;
  if (stored) {
    record.counts.lassoFromRecord += 1;
  } else {
    record.counts.lassoReadHere += 1;
  }
  return stored;
}

/** The record's entries of a note and page below a number (mark from the record). */
export function recordBelow(path: string, page: number, number: number): RecordEntry[] {
  return record.below(path, page, number);
}

/** The pen strokes noted on a note's page from `from` (ms) on (the loss counter). */
export function recordStrokesSince(path: string, page: number, from: number): RecordEntry[] {
  return record.strokesSince(path, page, from);
}

/** For the ink probe: a recorded stroke's points in page pixels, on the note last seen. */
export function recordedPageStroke(page: number, number: number, rect: Rect, size: PageSize): {points: XY[]; converted: boolean} | null {
  const entry = notePath ? record.find(notePath, page, number, rect) : null;
  const points = entry ? pagePointsOf(entry, size) : null;
  return entry && points ? {points, converted: points !== entry.points} : null;
}

export function penUpRecordSnapshot(): Record<string, unknown> {
  const {counts} = record;
  return {
    on: penUpRecordOn(),
    since: since ? new Date(since).toISOString() : null,
    entries: record.size,
    ...counts,
    readMsAverage: counts.reads > 0 ? Math.round(counts.readMsTotal / counts.reads) : null,
  };
}
