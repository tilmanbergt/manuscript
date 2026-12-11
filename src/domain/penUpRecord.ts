/**
 * The pen-up record (technical-design-pen-up-record.md §3): the strokes the user wrote, as NOTE
 * reported them at the pen-up, with their points once read. A stroke is known by note, page,
 * number and place – never by uuid, which names a read, not a stroke. Pure.
 */
import type {MarkStroke} from './marks/markStroke';
import type {PageSize, StoredStroke} from './penEditModel';
import {emrToPage, looksLikePenCoordinates, sameStroke, type XY} from './penCoordinates';
import type {Rect} from './textboxModel';

/** The lasso's own trail is drawn this thin (device finding, supernote-host-facts.md). */
export const LASSO_TRAIL_THICKNESS = 200;
/** Entries kept: about 25 lines of handwriting. */
export const RECORD_CAP = 500;

export type EntryKind = 'stroke' | 'trail' | 'other';

export type RecordEntry = {
  at: number;
  notePath: string;
  page: number;
  num: number;
  rect: Rect | null;
  kind: EntryKind;
  thickness: number | null;
  penColor: number | null;
  penType: number | null;
  layerNum: number | null;
  maxX: number | null;
  maxY: number | null;
  /** Pen coordinates as read; null until read. */
  points: XY[] | null;
  pressures: number[] | null;
  error: string | null;
};

/** A pen stroke, the lasso's trail, or anything else (a shape, a geometry). */
export function kindOf(type: number | null, thickness: number | null): EntryKind {
  if (type !== null && type !== 0) {
    return 'other';
  }
  return thickness === LASSO_TRAIL_THICKNESS ? 'trail' : 'stroke';
}

export type RecordCounts = {
  added: number;
  reads: number;
  readFailures: number;
  readMsTotal: number;
  readMsMax: number;
  lassoFromRecord: number;
  lassoReadHere: number;
  /** Strokes NOTE reported again: in the same pen-up event, or in a later one. Noted once. */
  repeatsInEvent: number;
  repeatsLater: number;
};

/** A stroke reported again within this time, with the same number and place, is the same stroke. */
export const REPEAT_MS = 2000;

export class PenUpRecord {
  private entries: RecordEntry[] = [];
  readonly counts: RecordCounts = {added: 0, reads: 0, readFailures: 0, readMsTotal: 0, readMsMax: 0, lassoFromRecord: 0, lassoReadHere: 0, repeatsInEvent: 0, repeatsLater: 0};

  constructor(private readonly cap = RECORD_CAP) {}

  get size(): number {
    return this.entries.length;
  }

  /**
   * Notes a stroke; NOTE can report one stroke twice (same number, same place), and then the
   * entry already noted is kept and returned, so its points are read once and every lookup sees them.
   */
  add(entry: RecordEntry): RecordEntry {
    const noted = this.repeatOf(entry);
    if (noted) {
      if (noted.at === entry.at) {
        this.counts.repeatsInEvent += 1;
      } else {
        this.counts.repeatsLater += 1;
      }
      return noted;
    }
    this.entries.push(entry);
    this.counts.added += 1;
    if (this.entries.length > this.cap) {
      this.entries.splice(0, this.entries.length - this.cap);
    }
    return entry;
  }

  private repeatOf(entry: RecordEntry): RecordEntry | null {
    for (let index = this.entries.length - 1; index >= 0; index--) {
      const item = this.entries[index];
      if (entry.at - item.at > REPEAT_MS) {
        return null;
      }
      const samePlace = item.rect && entry.rect ? sameStroke(item.rect, entry.rect) : item.rect === entry.rect;
      if (item.page === entry.page && item.num === entry.num && item.kind === entry.kind && samePlace) {
        return item;
      }
    }
    return null;
  }

  /** Stores the points read for a noted entry (the one `add` returned). */
  setPoints(entry: RecordEntry, read: {points: XY[]; pressures: number[]; ms: number; error: string | null}): void {
    this.counts.reads += 1;
    this.counts.readMsTotal += read.ms;
    this.counts.readMsMax = Math.max(this.counts.readMsMax, read.ms);
    const failed = read.error !== null || read.points.length === 0;
    if (failed) {
      this.counts.readFailures += 1;
    }
    entry.points = failed ? null : read.points;
    entry.pressures = failed ? null : read.pressures;
    entry.error = read.error;
  }

  /** The newest entry of this note and page with this number and place. */
  find(notePath: string, page: number, num: number, rect: Rect): RecordEntry | null {
    for (let index = this.entries.length - 1; index >= 0; index--) {
      const entry = this.entries[index];
      if (entry.notePath === notePath && entry.page === page && entry.num === num && entry.rect && sameStroke(entry.rect, rect)) {
        return entry;
      }
    }
    return null;
  }

  /** Pen strokes noted on this note and page from `from` (ms) on, oldest first. */
  strokesSince(notePath: string, page: number, from: number): RecordEntry[] {
    return this.entries.filter(entry => entry.kind === 'stroke' && entry.notePath === notePath && entry.page === page && entry.at >= from);
  }

  /** Entries of this note and page with a number below `num`, highest number first; one per number (the newest). */
  below(notePath: string, page: number, num: number): RecordEntry[] {
    const byNum = new Map<number, RecordEntry>();
    for (const entry of this.entries) {
      if (entry.notePath === notePath && entry.page === page && entry.num < num) {
        byNum.set(entry.num, entry);
      }
    }
    return [...byNum.values()].sort((a, b) => b.num - a.num);
  }
}

/** An entry's points in page pixels: converted from pen coordinates when they lie outside the page. */
export function pagePointsOf(entry: RecordEntry, size: PageSize): XY[] | null {
  if (!entry.points) {
    return null;
  }
  if (entry.maxX && entry.maxY && looksLikePenCoordinates(entry.points, size)) {
    return emrToPage(entry.points, entry.maxX, entry.maxY, size);
  }
  return entry.points;
}

/** The entry as the lasso read would store it; null without points. */
export function storedStrokeOf(entry: RecordEntry, size: PageSize): StoredStroke | null {
  const points = pagePointsOf(entry, size);
  if (!points || points.length === 0) {
    return null;
  }
  return {
    thickness: entry.thickness,
    penColor: entry.penColor,
    penType: entry.penType,
    layerNum: entry.layerNum,
    points: points.flatMap(point => [Math.round(point.x), Math.round(point.y)]),
    pressures: entry.pressures ?? [],
  };
}

/** The id a window stroke from the record carries until NOTE confirms it. */
export function recordStrokeId(num: number): string {
  return `rec:${num}`;
}

/** The entry as a look-back window stroke, with its points; null without place or points. */
export function markStrokeOf(entry: RecordEntry, size: PageSize): MarkStroke | null {
  const points = pagePointsOf(entry, size);
  if (!entry.rect || !points) {
    return null;
  }
  return {id: recordStrokeId(entry.num), numInPage: entry.num, rect: entry.rect, points, straightLine: false};
}

/**
 * The entry as a stroke in page pixels, its rect taken from its points (bracket text,
 * technical-design-bracket-text.md §5): NOTE's rect in the pen-up event can be in pen coordinates
 * like the points, which then no longer match it. Null without points.
 */
export function pageStrokeOf(entry: RecordEntry, size: PageSize): MarkStroke | null {
  const points = pagePointsOf(entry, size);
  if (!points || points.length === 0) {
    return null;
  }
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  const rect = {left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys)};
  return {id: recordStrokeId(entry.num), numInPage: entry.num, rect, points, straightLine: false};
}

/** Why a mark wasn't taken from the record; today's look-back runs instead. */
export type RecordFallback = 'empty' | 'noPoints' | 'shape' | 'tooShort' | 'unexplained' | 'confirm' | 'noMark';

/** How many numbers without a record entry are read to explain them before giving up. */
export const MAX_GAP_READS = 6;

export type RecordWindow =
  | {ok: true; window: MarkStroke[]; known: Set<number>; trails: number[]; from: number}
  | {ok: false; reason: RecordFallback};

/**
 * The look-back window built from the record (technical-design-pen-up-record.md §4): the newest
 * pen strokes below the lasso's lowest number, as window strokes with their points, those owned
 * by tagged texts left out, up to `maxStrokes`. A shape or a stroke without points among them, or
 * no stroke at all, sends the tag to today's look-back. `from` is the lowest number the window
 * vouches for: the oldest stroke taken, or `floor` when the window isn't full – the lowest number
 * today's look-back would read (older strokes might belong to the mark).
 */
export function recordWindow(
  entries: RecordEntry[],
  size: PageSize,
  isOwned: (rect: Rect) => boolean,
  maxStrokes: number,
  floor = 1,
): RecordWindow {
  const window: MarkStroke[] = [];
  const known = new Set<number>();
  const trails: number[] = [];
  let from = Math.max(1, floor);
  for (const entry of entries) {
    known.add(entry.num);
    if (entry.kind === 'trail') {
      trails.push(entry.num);
      continue;
    }
    if (entry.kind === 'other') {
      return {ok: false, reason: 'shape'};
    }
    if (!entry.rect) {
      return {ok: false, reason: 'noPoints'};
    }
    if (isOwned(entry.rect)) {
      continue;
    }
    const stroke = markStrokeOf(entry, size);
    if (!stroke) {
      return {ok: false, reason: 'noPoints'};
    }
    window.push(stroke);
    if (window.length >= maxStrokes) {
      from = entry.num;
      break;
    }
  }
  if (window.length === 0) {
    return {ok: false, reason: 'empty'};
  }
  return {ok: true, window, known, trails: trails.filter(value => value >= from), from};
}

/**
 * Whether a stroke taken for a lasso trail is still on the page: then it was a thin pen stroke,
 * not a trail (a trail is gone once the lasso closes), and the record can't vouch for the window.
 */
export function trailStillThere(trails: number[], listed: number[]): boolean {
  const onPage = new Set(listed);
  return trails.some(value => onPage.has(value));
}

/** Numbers on the page from `from` below `lowest` the record doesn't know. */
export function unexplainedNumbers(listed: number[], from: number, lowest: number, known: Set<number>): number[] {
  return listed.filter(value => value >= from && value < lowest && !known.has(value)).sort((a, b) => b - a);
}

/** The record number behind a window stroke id, or null. */
export function recordNumberOf(id: string): number | null {
  const match = /^rec:(\d+)$/.exec(id);
  return match ? Number(match[1]) : null;
}

/**
 * Tagging the strokes later (technical-design-pen-up-record.md §9): for each wanted place, the
 * one stroke on the page in that place (`sameStroke`). A place two strokes match is skipped, so is
 * a stroke another place took or that is tagged for another text.
 */
export function matchByPlace<T extends {rect: Rect | null; tagId: string | null}>(
  strokes: T[],
  wanted: Array<{rect: Rect; role: 'stroke' | 'mark' | 'frame'}>,
  ownId: string,
): Array<{stroke: T; role: 'stroke' | 'mark' | 'frame'}> {
  const used = new Set<T>();
  const found: Array<{stroke: T; role: 'stroke' | 'mark' | 'frame'}> = [];
  for (const place of wanted) {
    const hits = strokes.filter(item => item.rect && sameStroke(item.rect, place.rect) && (item.tagId === null || item.tagId === ownId));
    if (hits.length === 1 && !used.has(hits[0])) {
      used.add(hits[0]);
      found.push({stroke: hits[0], role: place.role});
    }
  }
  return found;
}

/**
 * The noted strokes no stroke on the page stands in for (same place, `sameStroke`): written after
 * the tap and gone by the time the page is read. NOTE drops strokes written during an insert or a
 * save; a stroke the user erased or moved counts too (erasing and moving send no pen-up).
 */
export function missingStrokes(noted: RecordEntry[], onPage: Rect[]): Rect[] {
  return noted.flatMap(entry => (entry.rect && !onPage.some(rect => sameStroke(rect, entry.rect as Rect)) ? [entry.rect] : []));
}

/** "No strokes lost in 3 checked tags." / "2 strokes lost in 1 of 3 checked tags." */
export function lossLine(counts: {checked: number; strokesMissing: number; tagsWithLoss: number}): string {
  if (counts.checked === 0) {
    return 'No tag checked for lost strokes yet in this session.';
  }
  const tags = `${counts.checked} checked ${counts.checked === 1 ? 'tag' : 'tags'}`;
  if (counts.strokesMissing === 0) {
    return `No strokes lost in ${tags}.`;
  }
  const strokes = `${counts.strokesMissing} ${counts.strokesMissing === 1 ? 'stroke' : 'strokes'}`;
  return `${strokes} lost in ${counts.tagsWithLoss} of ${tags}.`;
}
