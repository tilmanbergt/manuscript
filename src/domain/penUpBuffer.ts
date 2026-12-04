/**
 * Probe round 2 (technical-design-ink-timing-probe.md §11): what pen-ups carry, and whether a
 * buffer of recent pen-ups knows the strokes a tag needs. Pure: the payload's field kinds, the
 * per-pen-up details, and the lookups of strokes in the buffer.
 */
import {sameStroke, type PenUp} from './inkProbe';
import type {Rect} from './textboxModel';

const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * A value's kind, one level deep for objects: "number", "string(12)", "array(40)",
 * "object{size:function,uuid:string(36)}", "function", "null". Never the values themselves.
 */
export function kindOf(value: unknown, depth = 1): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return `array(${value.length})`;
  }
  if (typeof value === 'string') {
    return `string(${value.length})`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value as object).sort();
    if (depth <= 0) {
      return `object(${keys.length})`;
    }
    const raw = value as Record<string, unknown>;
    return `object{${keys.map(key => `${key}:${kindOf(raw[key], depth - 1)}`).join(',')}}`;
  }
  return typeof value;
}

/** Every field of a payload element with its kind. */
export function fieldKinds(item: unknown): Record<string, string> {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return {};
  }
  const raw = item as Record<string, unknown>;
  const kinds: Record<string, string> = {};
  for (const key of Object.keys(raw).sort()) {
    kinds[key] = kindOf(raw[key]);
  }
  return kinds;
}

/** A pen-up's fields beyond the ones the timeline keeps. */
export type PenUpDetail = {
  at: number;
  uuid: string | null;
  type: number | null;
  status: number | null;
  layerNum: number | null;
  thickness: number | null;
  maxX: number | null;
  maxY: number | null;
};

/** A pen-up payload's elements (an array, or one object). */
export function payloadItems(payload: unknown): Array<Record<string, unknown>> {
  const items = Array.isArray(payload) ? payload : payload && typeof payload === 'object' ? [payload] : [];
  return items.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item));
}

export function penUpDetailsOf(payload: unknown, at: number): PenUpDetail[] {
  return payloadItems(payload).map(item => ({
    at,
    uuid: typeof item.uuid === 'string' ? item.uuid : null,
    type: num(item.type),
    status: num(item.status),
    layerNum: num(item.layerNum),
    thickness: num(item.thickness),
    maxX: num(item.maxX),
    maxY: num(item.maxY),
  }));
}

/** Groups payload elements that look alike: their type and their field kinds. */
export function payloadSignature(item: unknown): string {
  const type = item && typeof item === 'object' ? num((item as Record<string, unknown>).type) : null;
  const kinds = fieldKinds(item);
  return `${type ?? '?'}|${Object.keys(kinds)
    .map(key => `${key}:${kinds[key].replace(/\(\d+\)/g, '')}`)
    .join(',')}`;
}

/** A stroke as the plugin read it (lasso, look-back, page file). */
export type KnownStroke = {uuid: string | null; numInPage: number | null; rect: Rect | null};

export type BufferLookup = {
  asked: number;
  byUuid: number;
  byRect: number;
  missing: number;
  /** Of the strokes found, how many had the same number on the page in the pen-up. */
  sameNumber: number;
};

/** The newest pen-up for each stroke: by uuid, else by the same rect; on `page` only. */
function findInBuffer(stroke: KnownStroke, mine: PenUp[]): {penUp: PenUp; by: 'uuid' | 'rect'} | null {
  if (stroke.uuid) {
    for (let index = mine.length - 1; index >= 0; index--) {
      if (mine[index].uuid === stroke.uuid) {
        return {penUp: mine[index], by: 'uuid'};
      }
    }
  }
  const rect = stroke.rect;
  if (rect) {
    for (let index = mine.length - 1; index >= 0; index--) {
      const other = mine[index].rect;
      if (other && sameStroke(other, rect)) {
        return {penUp: mine[index], by: 'rect'};
      }
    }
  }
  return null;
}

/** The buffer's strokes on `page`: pen strokes only, without lasso trails. */
function onPage(penUps: PenUp[], page: number): PenUp[] {
  return penUps.filter(
    penUp => (penUp.page === null || penUp.page === page) && (penUp.type === null || penUp.type === 0) && !penUp.lasso,
  );
}

/** The lasso's own trail: thinner than any pen, drawn while NOTE can't take handwriting (§11). */
export const LASSO_TRAIL_THICKNESS = 200;

export function looksLikeLassoTrail(thickness: number | null, canHandwrite: boolean | null): boolean {
  return thickness === LASSO_TRAIL_THICKNESS && canHandwrite === false;
}

/** How many of `strokes` the buffer knows, and how. */
export function lookUpInBuffer(strokes: KnownStroke[], penUps: PenUp[], page: number): BufferLookup {
  const mine = onPage(penUps, page);
  const result: BufferLookup = {asked: strokes.length, byUuid: 0, byRect: 0, missing: 0, sameNumber: 0};
  for (const stroke of strokes) {
    const found = findInBuffer(stroke, mine);
    if (!found) {
      result.missing += 1;
      continue;
    }
    if (found.by === 'uuid') {
      result.byUuid += 1;
    } else {
      result.byRect += 1;
    }
    if (stroke.numInPage !== null && found.penUp.numInPage === stroke.numInPage) {
      result.sameNumber += 1;
    }
  }
  return result;
}

function inside(inner: Rect, outer: Rect): boolean {
  return inner.left >= outer.left && inner.top >= outer.top && inner.right <= outer.right && inner.bottom <= outer.bottom;
}

/**
 * Pen-ups of strokes inside `rect` that `known` doesn't have: what the buffer would put into a
 * lasso that the lasso didn't contain (erased strokes, strokes only partly inside, or the lasso's
 * own trail).
 */
export function extraInside(rect: Rect, known: KnownStroke[], penUps: PenUp[], page: number): number {
  const uuids = new Set(known.map(stroke => stroke.uuid).filter((uuid): uuid is string => !!uuid));
  const rects = known.map(stroke => stroke.rect).filter((item): item is Rect => !!item);
  const seen = new Set<string>();
  let extra = 0;
  for (const penUp of onPage(penUps, page)) {
    if (!penUp.rect || !inside(penUp.rect, rect)) {
      continue;
    }
    if (penUp.uuid && (uuids.has(penUp.uuid) || seen.has(penUp.uuid))) {
      continue;
    }
    const penRect = penUp.rect;
    if (rects.some(item => sameStroke(item, penRect))) {
      continue;
    }
    if (penUp.uuid) {
      seen.add(penUp.uuid);
    }
    extra += 1;
  }
  return extra;
}

/** "Check buffer": the buffer's strokes on a page against the page file. */
export type BufferCheck = {
  at: number;
  page: number;
  /** Pen-ups recorded for this page, and the time of the oldest. */
  buffered: number;
  oldestAt: number | null;
  /** Buffered strokes still in the file, and those gone (erased, undone, moved by a lasso). */
  stillThere: number;
  /** How the strokes still there were found: by id, or only by position. */
  stillThereBy?: {uuid: number; rect: number};
  /** Lasso trails in the buffer for this page, left out of the counts. */
  lassoTrails?: number;
  gone: number;
  goneNumbers: number[];
  /** Strokes in the file, and those the buffer doesn't know (older, redone, pasted, moved). */
  inFile: number;
  unknownToBuffer: number;
};

const MAX_LISTED = 20;

export function checkBuffer(penUps: PenUp[], page: number, strokes: KnownStroke[], at: number): BufferCheck {
  const mine = onPage(penUps, page);
  const unique: PenUp[] = [];
  const uuids = new Set<string>();
  for (let index = mine.length - 1; index >= 0; index--) {
    const penUp = mine[index];
    if (penUp.uuid) {
      if (uuids.has(penUp.uuid)) {
        continue;
      }
      uuids.add(penUp.uuid);
    }
    unique.unshift(penUp);
  }
  const fileUuids = new Set(strokes.map(stroke => stroke.uuid).filter((uuid): uuid is string => !!uuid));
  const fileRects = strokes.map(stroke => stroke.rect).filter((rect): rect is Rect => !!rect);
  let byUuid = 0;
  let byRect = 0;
  const gone = unique.filter(penUp => {
    if (penUp.uuid && fileUuids.has(penUp.uuid)) {
      byUuid += 1;
      return false;
    }
    const rect = penUp.rect;
    if (rect && fileRects.some(item => sameStroke(item, rect))) {
      byRect += 1;
      return false;
    }
    return true;
  });
  const unknown = strokes.filter(stroke => !findInBuffer(stroke, unique));
  return {
    at,
    page,
    buffered: unique.length,
    oldestAt: unique.length > 0 ? unique[0].at : null,
    stillThere: unique.length - gone.length,
    stillThereBy: {uuid: byUuid, rect: byRect},
    lassoTrails: penUps.filter(penUp => penUp.lasso && (penUp.page === null || penUp.page === page)).length,
    gone: gone.length,
    goneNumbers: gone
      .map(penUp => penUp.numInPage)
      .filter((value): value is number => value !== null)
      .slice(-MAX_LISTED),
    inFile: strokes.length,
    unknownToBuffer: unknown.length,
  };
}

/** "Buffer: 38 on page · 2 gone · 120 in file, 84 unknown to it". */
export function bufferCheckLine(check: BufferCheck): string {
  const by = check.stillThereBy ? ` (by id ${check.stillThereBy.uuid}, by place ${check.stillThereBy.rect})` : '';
  return `Buffer: ${check.buffered} on page · ${check.stillThere} there${by} · ${check.gone} gone · ${check.inFile} in file, ${check.unknownToBuffer} unknown to it`;
}

/** One way of asking NOTE whether strokes still exist, timed, with its answer per stroke (§11). */
export type ExistenceAnswer = 'present' | 'absent' | 'error';
export type ExistenceProbe = {
  method: string;
  ms: number;
  answers: ExistenceAnswer[];
  value?: number | null;
  error?: string | null;
  /** What came back per stroke, where the method gives more than yes or no. */
  got?: string[];
};

/** The existence check of some strokes, and what each really is when known ("Check buffer"). */
export type ExistenceCheck = {at: number; expected: Array<'present' | 'absent'> | null; probes: ExistenceProbe[]};

/**
 * "numList 35 ms · element 120 ms, 1 wrong · cache 8 ms, 2 wrong · count 20 ms": each method's
 * time and, when the truth is known, how many strokes it got wrong.
 */
export function existenceLine(check: ExistenceCheck): string {
  return check.probes
    .map(probe => {
      if (probe.error) {
        return `${probe.method} ${probe.ms} ms, failed`;
      }
      const expected = check.expected;
      if (!expected || probe.answers.length === 0) {
        return `${probe.method} ${probe.ms} ms`;
      }
      const wrong = probe.answers.filter((answer, index) => answer !== expected[index]).length;
      return `${probe.method} ${probe.ms} ms${wrong > 0 ? `, ${wrong} wrong` : ', all right'}`;
    })
    .join(' · ');
}

const MAX_SAMPLES = 3;

/** Up to three strokes still on the page and three gone, for the existence check. */
export function existenceSamples(penUps: PenUp[], page: number, strokes: KnownStroke[]): {present: KnownStroke[]; gone: KnownStroke[]} {
  const mine = onPage(penUps, page);
  const fileUuids = new Set(strokes.map(stroke => stroke.uuid).filter((uuid): uuid is string => !!uuid));
  const fileRects = strokes.map(stroke => stroke.rect).filter((rect): rect is Rect => !!rect);
  const present: KnownStroke[] = [];
  const gone: KnownStroke[] = [];
  const seen = new Set<string>();
  for (let index = mine.length - 1; index >= 0; index--) {
    const penUp = mine[index];
    if (!penUp.uuid || seen.has(penUp.uuid)) {
      continue;
    }
    seen.add(penUp.uuid);
    const known = {uuid: penUp.uuid, numInPage: penUp.numInPage, rect: penUp.rect};
    const rect = penUp.rect;
    const there = fileUuids.has(penUp.uuid) || (!!rect && fileRects.some(item => sameStroke(item, rect)));
    if (there && present.length < MAX_SAMPLES) {
      present.push(known);
    } else if (!there && gone.length < MAX_SAMPLES) {
      gone.push(known);
    }
  }
  return {present, gone};
}

/** A point as the SDK's accessors give it. */
export type XY = {x: number; y: number};

/**
 * Pen (EMR) coordinates of a pen-up's points to page pixels: x runs along the page's height,
 * y back across its width (device finding, supernote-host-facts.md).
 */
export function emrToPage(points: XY[], maxX: number, maxY: number, size: {width: number; height: number}): XY[] {
  return points.map(point => ({x: ((maxY - point.y) * size.width) / maxY, y: (point.x * size.height) / maxX}));
}

/** Whether points can't be page pixels: some lie outside the page. */
export function looksLikePenCoordinates(points: XY[], size: {width: number; height: number}): boolean {
  return points.some(point => point.x > size.width + 1 || point.y > size.height + 1);
}

/** One stroke's points from the record against the lasso's: counts and the largest gap. */
export type PointsDiff = {recordCount: number; lassoCount: number; maxDeltaPx: number};

export function comparePoints(record: XY[], lasso: XY[]): PointsDiff {
  const shared = Math.min(record.length, lasso.length);
  let maxDeltaPx = 0;
  for (let index = 0; index < shared; index++) {
    maxDeltaPx = Math.max(maxDeltaPx, Math.hypot(record[index].x - lasso[index].x, record[index].y - lasso[index].y));
  }
  return {recordCount: record.length, lassoCount: lasso.length, maxDeltaPx: Math.round(maxDeltaPx * 10) / 10};
}

/** The record's points against a tag's lasso, over all strokes found in the record. */
export type PointsCheck = {compared: number; sameCount: number; maxDeltaPx: number; converted: boolean; noPoints: number};

export function summarisePointDiffs(diffs: PointsDiff[], converted: boolean, noPoints: number): PointsCheck {
  return {
    compared: diffs.length,
    sameCount: diffs.filter(diff => diff.recordCount === diff.lassoCount).length,
    maxDeltaPx: diffs.reduce((max, diff) => Math.max(max, diff.maxDeltaPx), 0),
    converted,
    noPoints,
  };
}

/** "Points: 12 of 12 same count, largest gap 0.4 px", or null without a comparison. */
export function pointsCheckLine(check: PointsCheck | undefined): string | null {
  if (!check || check.compared === 0) {
    return null;
  }
  return `Points: ${check.sameCount} of ${check.compared} same count, largest gap ${check.maxDeltaPx} px${check.converted ? ' (converted)' : ''}${check.noPoints > 0 ? `, ${check.noPoints} without points` : ''}`;
}

/**
 * Whether the lasso made NOTE write the page: of the record's strokes on the page (written in the
 * last `windowMs`), how many numbers the written note already lists at the tap.
 */
export function writtenAtTap(penUps: PenUp[], page: number, nums: number[], at: number, windowMs: number): {recent: number; listed: number} {
  const listed = new Set(nums);
  const recent = onPage(penUps, page).filter(penUp => at - penUp.at <= windowMs && penUp.numInPage !== null);
  return {recent: recent.length, listed: recent.filter(penUp => listed.has(penUp.numInPage as number)).length};
}
