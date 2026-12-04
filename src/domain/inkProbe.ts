/**
 * The ink timing probe (technical-design-ink-timing-probe.md §4, §5): what happens to the user's
 * ink while the plugin calls NOTE. Pen-ups and the plugin's steps are recorded on one timeline; a
 * run's strokes are then looked up in the page file. Pure: the record types, the payload parsing,
 * the matching, the phases and the summary.
 */
import type {ExistenceCheck, PointsCheck} from './penUpBuffer';
import type {Rect} from './textboxModel';

/** One pen-up as the host reported it; times are epoch milliseconds. */
export type PenUp = {
  at: number;
  page: number | null;
  uuid: string | null;
  numInPage: number | null;
  type: number | null;
  rect: Rect | null;
  /** Marked once NOTE said it can't take handwriting right after it: the lasso's own trail (§11). */
  lasso?: boolean;
};

/** A step of the plugin on the timeline: a tag step, or a probe call's start or end. */
export type ProbeMark = {
  at: number;
  /** `tag:<id>` for a tag's steps, `run:<id>` for a probe run's calls. */
  source: string;
  name: string;
  /** For a call's end. */
  ok?: boolean;
  error?: string | null;
  ms?: number;
};

export type ProbeKind = 'W0' | 'W1' | 'W2' | 'W3' | 'W4' | 'W6' | 'R1' | 'R2' | 'W5';

/** What each run does, for the card and the report. */
export const PROBE_LABELS: Record<ProbeKind, string> = {
  W0: 'Baseline (no calls)',
  W1: 'Change an element',
  W2: 'Insert an element',
  W3: 'Save the note',
  W4: 'Read the page',
  W6: 'Insert when the pen rests',
  R1: 'Recognize',
  R2: 'Recognize, cancel on pen-up',
  W5: 'Real tag',
};

/** Where a stroke ended up when the page file was read. */
export type StrokeFate = 'inFile' | 'notInFile' | 'unknown';

export type StrokeRow = {
  /** Milliseconds since the run started. */
  t: number;
  phase: string;
  fate: StrokeFate;
  /** The second read's fate ("Check again"), when there was one. */
  fateAgain?: StrokeFate;
  /** How it was found in the file. */
  by?: 'uuid' | 'rect';
  numInPage: number | null;
  rect: Rect | null;
};

export type RunCounts = {recorded: number; inFile: number; notInFile: number; unknown: number};

export type ProbeRun = {
  id: string;
  kind: ProbeKind;
  cardOpen: boolean;
  /** 0-based; null until the page is known. */
  page: number | null;
  startedAt: number;
  endedAt: number | null;
  /** Calls the run made, and how many failed. */
  calls: number;
  failedCalls: number;
  /** R2: milliseconds from a pen-up to the cancelled recognition returning. */
  cancelMs: number[];
  /** W6: how long each insert waited for the pen to rest, in milliseconds. */
  waitMs?: number[];
  rows: StrokeRow[];
  counts: RunCounts | null;
  /** Where the run's heartbeat timer fired late: ms since the run started, and how long it was silent. */
  timerGaps?: TimerGap[];
  countsAgain?: RunCounts | null;
  auditError?: string | null;
  /** Why the run stopped early, when it did. */
  error?: string | null;
  /** How the audit found the run's strokes in the file (by uuid, by rect). */
  matchedBy?: {uuid: number; rect: number};
  /** A real tag: its strokes looked up in the pen-up buffer (technical-design-ink-timing-probe.md §11). */
  buffer?: TagBufferCheck;
  /** A real tag: the existence check timed on its mark strokes, right after the tag ended. */
  existence?: ExistenceCheck;
};

/** A tag's lasso and mark strokes against the pen-up buffer, and the reads the buffer could save. */
export type TagBufferCheck = {
  lasso?: {asked: number; byUuid: number; byRect: number; missing: number; sameNumber: number; extraInside: number; readMs: number; parts?: Record<string, number>};
  mark?: {asked: number; byUuid: number; byRect: number; missing: number; sameNumber: number; readMs: number};
  /** The record's points against the lasso's (§12). */
  points?: PointsCheck | null;
  /** At the tap, how many recent strokes the written note already listed (does the lasso write the page?). */
  written?: {recent: number; listed: number; ms: number; error: string | null};
};

/** A stretch in which the plugin's timers didn't fire. */
export type TimerGap = {t: number; ms: number};

/** A heartbeat later than this after the one before counts as a stall. */
export const TIMER_STALL_MS = 1500;

/**
 * The stalls in a heartbeat timer's beats (epoch ms, in order): every gap longer than
 * `TIMER_STALL_MS`, from the run's start (`startedAt`) to its end.
 */
export function timerGaps(beats: number[], startedAt: number, endedAt: number): TimerGap[] {
  const times = [startedAt, ...beats.filter(at => at > startedAt && at < endedAt), endedAt];
  const gaps: TimerGap[] = [];
  for (let index = 1; index < times.length; index++) {
    const ms = times[index] - times[index - 1];
    if (ms > TIMER_STALL_MS) {
      gaps.push({t: times[index - 1] - startedAt, ms});
    }
  }
  return gaps;
}

/** "Waited for a pause 8× · longest 6.2 s" (W6), or null without waits. */
export function waitsLine(waits: number[] | undefined): string | null {
  if (!waits || waits.length === 0) {
    return null;
  }
  return `Waited for a pause ${waits.length}× · longest ${(Math.max(...waits) / 1000).toFixed(1)} s`;
}

/** "Timers stalled 2× · longest 8.2 s", or null without a stall. */
export function timerGapsLine(gaps: TimerGap[] | undefined): string | null {
  if (!gaps || gaps.length === 0) {
    return null;
  }
  const longest = Math.max(...gaps.map(gap => gap.ms));
  return `Timers stalled ${gaps.length}× · longest ${(longest / 1000).toFixed(1)} s`;
}

/** A stroke as read from the page file for the audit. */
export type PageStroke = {uuid: string | null; numInPage: number | null; rect: Rect | null};

/** How far apart two rects of the same stroke may be (page pixels per edge). */
export const SAME_STROKE_PX = 3;

/** `userData` of the probe's own elements. Never a pen-edit tag; never in the user's text. */
export const PROBE_USER_DATA_PREFIX = 'mnprobe:';

export function probeUserData(runId: string): string {
  return `${PROBE_USER_DATA_PREFIX}${runId}`;
}

export function isProbeUserData(userData: unknown): boolean {
  return typeof userData === 'string' && userData.startsWith(PROBE_USER_DATA_PREFIX);
}

/** Appends to a ring kept at `max` entries; returns how many were dropped. */
export function pushCapped<T>(list: T[], item: T, max: number): number {
  list.push(item);
  const over = list.length - max;
  if (over > 0) {
    list.splice(0, over);
    return over;
  }
  return 0;
}

const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

function rectOf(value: unknown): Rect | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const left = num(raw.up_left_point_x) ?? num(raw.left);
  const top = num(raw.up_left_point_y) ?? num(raw.top);
  const right = num(raw.down_right_point_x) ?? num(raw.right);
  const bottom = num(raw.down_right_point_y) ?? num(raw.bottom);
  return left !== null && top !== null && right !== null && bottom !== null ? {left, top, right, bottom} : null;
}

/**
 * A pen-up payload's elements as records. The payload isn't documented: every field is read
 * defensively, the rect from `recognizeResult` (as for elements read from a page) or `rect`.
 */
export function penUpsOf(payload: unknown, at: number): PenUp[] {
  const items = Array.isArray(payload) ? payload : payload && typeof payload === 'object' ? [payload] : [];
  return items
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map(item => ({
      at,
      page: num(item.pageNum) ?? num(item.page),
      uuid: typeof item.uuid === 'string' ? item.uuid : null,
      numInPage: num(item.numInPage),
      type: num(item.type),
      rect: rectOf(item.recognizeResult) ?? rectOf(item.rect),
    }));
}

/** The payload's field names, recorded once so the report shows what the host sends. */
export function payloadShape(payload: unknown): {isArray: boolean; length: number; keys: string[]} {
  const first = Array.isArray(payload) ? payload[0] : payload;
  return {
    isArray: Array.isArray(payload),
    length: Array.isArray(payload) ? payload.length : payload ? 1 : 0,
    keys: first && typeof first === 'object' ? Object.keys(first).sort() : [],
  };
}

/**
 * The phase a moment belongs to: the call running then ("during save"), else the last step
 * before it ("after strokes.tag": a tag step is logged right before the call it names), else
 * "before". A probe call runs from its `<name>.start` mark to its `<name>.end` mark.
 */
export function phaseOf(at: number, marks: ProbeMark[]): string {
  const sorted = [...marks].sort((a, b) => a.at - b.at);
  const open = new Map<string, number>();
  let last: ProbeMark | null = null;
  for (const mark of sorted) {
    if (mark.at > at) {
      break;
    }
    if (mark.name.endsWith('.start')) {
      open.set(mark.name.slice(0, -'.start'.length), mark.at);
    } else if (mark.name.endsWith('.end')) {
      open.delete(mark.name.slice(0, -'.end'.length));
    }
    last = mark;
  }
  if (open.size > 0) {
    return `during ${[...open.keys()].join(' + ')}`;
  }
  return last ? `after ${last.name}` : 'before';
}

/** Two rects of the same stroke: every edge within `SAME_STROKE_PX`. */
export function sameStroke(a: Rect, b: Rect): boolean {
  return (
    Math.abs(a.left - b.left) <= SAME_STROKE_PX &&
    Math.abs(a.top - b.top) <= SAME_STROKE_PX &&
    Math.abs(a.right - b.right) <= SAME_STROKE_PX &&
    Math.abs(a.bottom - b.bottom) <= SAME_STROKE_PX
  );
}

/** How each pen-up was found in the page file: by uuid, by rect, or not at all. */
export type MatchedBy = 'uuid' | 'rect' | null;

/**
 * Each pen-up's fate in the page file: found by uuid, else by the same rect (one page stroke for
 * one pen-up). A pen-up with neither is `unknown`. `by` says how each was found.
 */
export function matchStrokesBy(penUps: PenUp[], strokes: PageStroke[]): {fates: StrokeFate[]; by: MatchedBy[]} {
  const used = new Set<number>();
  const byUuid = new Map<string, number>();
  strokes.forEach((stroke, position) => {
    if (stroke.uuid) {
      byUuid.set(stroke.uuid, position);
    }
  });
  const fates: StrokeFate[] = penUps.map(() => 'unknown');
  const by: MatchedBy[] = penUps.map(() => null);
  penUps.forEach((penUp, index) => {
    const position = penUp.uuid ? byUuid.get(penUp.uuid) : undefined;
    if (position !== undefined && !used.has(position)) {
      used.add(position);
      fates[index] = 'inFile';
      by[index] = 'uuid';
    }
  });
  penUps.forEach((penUp, index) => {
    if (fates[index] !== 'unknown' || !penUp.rect) {
      return;
    }
    const rect = penUp.rect;
    const position = strokes.findIndex((stroke, at) => !used.has(at) && !!stroke.rect && sameStroke(stroke.rect, rect));
    if (position >= 0) {
      used.add(position);
      fates[index] = 'inFile';
      by[index] = 'rect';
    } else {
      fates[index] = 'notInFile';
    }
  });
  return {fates, by};
}

export function matchStrokes(penUps: PenUp[], strokes: PageStroke[]): StrokeFate[] {
  return matchStrokesBy(penUps, strokes).fates;
}

export function countsOf(fates: StrokeFate[]): RunCounts {
  return {
    recorded: fates.length,
    inFile: fates.filter(fate => fate === 'inFile').length,
    notInFile: fates.filter(fate => fate === 'notInFile').length,
    unknown: fates.filter(fate => fate === 'unknown').length,
  };
}

/** The pen-ups of a run: in its time window and, once its page is known, on its page. */
export function runPenUps(run: Pick<ProbeRun, 'startedAt' | 'endedAt' | 'page'>, penUps: PenUp[]): PenUp[] {
  const end = run.endedAt ?? Infinity;
  return penUps.filter(
    penUp =>
      penUp.at >= run.startedAt &&
      penUp.at <= end &&
      (run.page === null || penUp.page === null || penUp.page === run.page) &&
      (penUp.type === null || penUp.type === 0) &&
      !penUp.lasso,
  );
}

/** The run's per-stroke table from its pen-ups, its marks and the page read. */
export function strokeRows(run: ProbeRun, penUps: PenUp[], marks: ProbeMark[], strokes: PageStroke[]): StrokeRow[] {
  const mine = runPenUps(run, penUps);
  const {fates, by} = matchStrokesBy(mine, strokes);
  return mine.map((penUp, index) => ({
    t: penUp.at - run.startedAt,
    phase: phaseOf(penUp.at, marks),
    fate: fates[index],
    ...(by[index] ? {by: by[index] as 'uuid' | 'rect'} : {}),
    numInPage: penUp.numInPage,
    rect: penUp.rect,
  }));
}

/** How many of the rows were found by uuid and by rect. */
export function matchedByOf(rows: StrokeRow[]): {uuid: number; rect: number} {
  return {uuid: rows.filter(row => row.by === 'uuid').length, rect: rows.filter(row => row.by === 'rect').length};
}

/** "Recorded 42 · in file 39 · not in file 3" (and "unknown" when some couldn't be matched). */
export function countsLine(counts: RunCounts): string {
  const parts = [`Recorded ${counts.recorded}`, `in file ${counts.inFile}`, `not in file ${counts.notInFile}`];
  if (counts.unknown > 0) {
    parts.push(`unknown ${counts.unknown}`);
  }
  return parts.join(' · ');
}

/** The strokes not in the file, grouped by phase: "2 during save", most first. */
export function missingByPhase(rows: StrokeRow[], again = false): Array<{phase: string; count: number}> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const fate = again ? row.fateAgain ?? row.fate : row.fate;
    if (fate === 'notInFile') {
      counts.set(row.phase, (counts.get(row.phase) ?? 0) + 1);
    }
  }
  return [...counts.entries()].map(([phase, count]) => ({phase, count})).sort((a, b) => b.count - a.count);
}

/**
 * "Buffer knew 12 of 12 lasso strokes (read 840 ms) · mark 2 of 2 (look-back 410 ms)", or null
 * for a run without the check.
 */
export function tagBufferLine(check: TagBufferCheck | undefined): string | null {
  if (!check || (!check.lasso && !check.mark)) {
    return null;
  }
  const parts: string[] = [];
  if (check.lasso) {
    const {asked, missing, readMs, extraInside} = check.lasso;
    parts.push(`Buffer knew ${asked - missing} of ${asked} lasso strokes (read ${readMs} ms)${extraInside > 0 ? `, ${extraInside} extra inside` : ''}`);
  }
  if (check.mark) {
    const {asked, missing, readMs} = check.mark;
    parts.push(`mark ${asked - missing} of ${asked} (look-back ${readMs} ms)`);
  }
  return parts.join(' · ');
}

/** "Lasso read: elements 210 · picture 380 · points 250 ms", or null without parts. */
export function lassoPartsLine(check: TagBufferCheck | undefined): string | null {
  const parts = check?.lasso?.parts;
  if (!parts || Object.keys(parts).length === 0) {
    return null;
  }
  return `Lasso read: ${Object.entries(parts)
    .map(([name, ms]) => `${name} ${ms}`)
    .join(' · ')} ms`;
}

/** "At the tap the written note listed 7 of 7 strokes of the last 2 min", or null. */
export function writtenLine(check: TagBufferCheck | undefined): string | null {
  const written = check?.written;
  if (!written) {
    return null;
  }
  if (written.error) {
    return `Number list not read: ${written.error}`;
  }
  return `At the tap the written note listed ${written.listed} of ${written.recent} strokes of the last 2 min (${written.ms} ms)`;
}
