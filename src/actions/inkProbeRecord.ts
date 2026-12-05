/**
 * Probe round 3 (technical-design-ink-timing-probe.md §12): the pen-up record with points, its
 * comparison against a tag's lasso, the start log, and the write tests of Settings → Ink test
 * (one stroke written from stored points; the page refreshed after a save). Runs only while the
 * pen timeline is recorded.
 */
import {
  comparePoints,
  emrToPage,
  looksLikePenCoordinates,
  summarisePointDiffs,
  type PointsCheck,
  type PointsDiff,
  type XY,
} from '../domain/penUpBuffer';
import {sameStroke, type PenUp} from '../domain/inkProbe';
import type {PageSize, StoredStroke} from '../domain/penEditModel';
import type {Rect} from '../domain/textboxModel';
import {appendProbeSessionLine, trimProbeSessionLog} from '../storage/probeSessionFile';
import {
  closePluginView,
  insertStoredStroke,
  jumpToNotePage,
  readPageSize,
  readPenUpStroke,
  reloadNoteFile,
  saveNote,
} from '../supernote/inkProbeCalls';
import {readNoteInfo} from '../supernote/noteElements';
import {getSettings} from '../storage/settingsFile';
import {queueHostWork} from './hostWork';
import {recordedPageStroke} from './penUpRecord';

/** Strokes whose points are kept. */
const MAX_STROKES = 500;
/** How far to the right the repair test writes its copy, in page pixels. */
const COPY_SHIFT_PX = 60;

type RecordedStroke = {
  at: number;
  page: number;
  num: number;
  rect: Rect;
  thickness: number | null;
  penColor: number | null;
  penType: number | null;
  maxX: number | null;
  maxY: number | null;
  points: XY[];
  pressures: number[];
  ms: number;
  error: string | null;
};

const strokes: RecordedStroke[] = [];
let dropped = 0;
let reads = 0;
let readErrors = 0;
let readMsTotal = 0;
let readMsMax = 0;

export type PenUpForRecord = PenUp & {
  thickness: number | null;
  penColor: number | null;
  penType: number | null;
  maxX: number | null;
  maxY: number | null;
};

/** Reads a stroke's points and pressures right after its pen-up and keeps them (§12). */
export function recordStrokePoints(penUp: PenUpForRecord): void {
  const {uuid, page, numInPage, rect} = penUp;
  if (!uuid || page === null || numInPage === null || !rect || (penUp.type !== null && penUp.type !== 0)) {
    return;
  }
  if (getSettings().experimental.penUpRecord) {
    // The pen-up record reads the points; comparisons use it (comparePointsWithLasso).
    return;
  }
  queueHostWork('probe.points', async () => {
      const read = await readPenUpStroke(uuid);
      reads += 1;
      readMsTotal += read.ms;
      readMsMax = Math.max(readMsMax, read.ms);
      if (read.error || read.points.length === 0) {
        readErrors += 1;
      }
      strokes.push({
        at: penUp.at,
        page,
        num: numInPage,
        rect,
        thickness: penUp.thickness,
        penColor: penUp.penColor,
        penType: penUp.penType,
        maxX: penUp.maxX,
        maxY: penUp.maxY,
        points: read.points,
        pressures: read.pressures,
        ms: read.ms,
        error: read.error,
      });
      if (strokes.length > MAX_STROKES) {
        dropped += strokes.length - MAX_STROKES;
        strokes.splice(0, strokes.length - MAX_STROKES);
      }
  });
}

/** The newest recorded stroke with this number and place on `page`. */
function recordedStroke(page: number, num: number, rect: Rect): RecordedStroke | null {
  for (let index = strokes.length - 1; index >= 0; index--) {
    const stroke = strokes[index];
    if (stroke.page === page && stroke.num === num && sameStroke(stroke.rect, rect)) {
      return stroke;
    }
  }
  return null;
}

function pagePoints(stroke: RecordedStroke, size: PageSize): {points: XY[]; converted: boolean} {
  if (stroke.maxX && stroke.maxY && looksLikePenCoordinates(stroke.points, size)) {
    return {points: emrToPage(stroke.points, stroke.maxX, stroke.maxY, size), converted: true};
  }
  return {points: stroke.points, converted: false};
}

function flatToXY(flat: number[]): XY[] {
  const points: XY[] = [];
  for (let index = 0; index + 1 < flat.length; index += 2) {
    points.push({x: flat[index], y: flat[index + 1]});
  }
  return points;
}

/**
 * A tag's lasso strokes (number, place and points as the lasso read them) against the record:
 * for each stroke the record knows by number and place, its points against the lasso's.
 */
export function comparePointsWithLasso(
  page: number,
  lasso: {nums: number[]; rects: Rect[]; strokes: StoredStroke[]},
  size: PageSize | null,
): PointsCheck | null {
  if (!size) {
    return null;
  }
  const diffs: PointsDiff[] = [];
  let converted = false;
  let noPoints = 0;
  lasso.nums.forEach((num, index) => {
    const rect = lasso.rects[index];
    const stroke = rect ? recordedStroke(page, num, rect) : null;
    if (!stroke) {
      // The pen-up record's own entry, when that runs instead (technical-design-pen-up-record.md).
      const fromRecord = rect ? recordedPageStroke(page, num, rect, size) : null;
      if (fromRecord) {
        diffs.push(comparePoints(fromRecord.points, flatToXY(lasso.strokes[index]?.points ?? [])));
        converted = converted || fromRecord.converted;
      }
      return;
    }
    if (stroke.points.length === 0) {
      noPoints += 1;
      return;
    }
    const mine = pagePoints(stroke, size);
    converted = converted || mine.converted;
    diffs.push(comparePoints(mine.points, flatToXY(lasso.strokes[index]?.points ?? [])));
  });
  return summarisePointDiffs(diffs, converted, noPoints);
}

export function strokeRecordSnapshot(): Record<string, unknown> {
  return {
    kept: strokes.length,
    dropped,
    reads,
    readErrors,
    readMsAverage: reads > 0 ? Math.round(readMsTotal / reads) : null,
    readMsMax,
    newest: strokes.slice(-5).map(stroke => ({
      at: stroke.at,
      page: stroke.page,
      num: stroke.num,
      points: stroke.points.length,
      pressures: stroke.pressures.length,
      first: stroke.points[0] ?? null,
      ms: stroke.ms,
      error: stroke.error,
    })),
  };
}

// ---- start log ----------------------------------------------------------------------------

const startedAt = Date.now();
let startLogged = false;

/** The plugin's start, once per JS context, when recording begins. */
export function logPluginStart(): void {
  if (startLogged) {
    return;
  }
  startLogged = true;
  trimProbeSessionLog()
    .then(() => appendProbeSessionLine({at: new Date(startedAt).toISOString(), event: 'start', recordingFrom: new Date().toISOString()}))
    .catch(() => undefined);
}

export function logLifeEvent(state: number | null): void {
  void appendProbeSessionLine({at: new Date().toISOString(), event: 'life', state});
}

// ---- write tests --------------------------------------------------------------------------

let lastTest: {at: number; name: string; result: string} | null = null;

export function lastWriteTest(): {at: number; name: string; result: string} | null {
  return lastTest;
}

/** Repair test: the newest recorded stroke of the current page, written again beside itself. */
export async function copyLastStroke(): Promise<string> {
  const finish = (result: string) => {
    lastTest = {at: Date.now(), name: 'Copy last stroke', result};
    return result;
  };
  try {
    const info = await readNoteInfo();
    const stroke = [...strokes].reverse().find(item => item.page === info.currentPage && item.points.length > 0);
    if (!stroke) {
      return finish('No recorded stroke on this page yet: write a dash first.');
    }
    const size = await readPageSize(info.notePath, info.currentPage);
    if (!size) {
      return finish('The page size could not be read.');
    }
    const {points} = pagePoints(stroke, size);
    const stored: StoredStroke = {
      thickness: stroke.thickness,
      penColor: stroke.penColor,
      penType: stroke.penType,
      layerNum: 0,
      points: points.flatMap(point => [Math.round(point.x + COPY_SHIFT_PX), Math.round(point.y)]),
      pressures: stroke.pressures,
    };
    const error = await insertStoredStroke(stored, info.currentPage);
    return finish(error ? `Not written: ${error}` : `Written: stroke #${stroke.num}, ${points.length} points, ${COPY_SHIFT_PX} px to the right.`);
  } catch (error) {
    return finish(`Failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Refresh test: save, close the card, then `reloadFile` or `jumpToPage` to the same page. The
 * result shows when the card is opened again. No timer on the way: the view is hidden.
 */
export async function refreshAfterSave(kind: 'reload' | 'jump'): Promise<void> {
  const name = kind === 'reload' ? 'Save + reload file' : 'Save + jump to this page';
  try {
    const info = await readNoteInfo();
    const saved = await saveNote();
    await closePluginView();
    const error = kind === 'reload' ? await reloadNoteFile() : await jumpToNotePage(info.currentPage);
    lastTest = {at: Date.now(), name, result: `${saved ? `save failed (${saved}), ` : ''}${error ?? 'done'}`};
  } catch (error) {
    lastTest = {at: Date.now(), name, result: `Failed: ${error instanceof Error ? error.message : String(error)}`};
  }
}
