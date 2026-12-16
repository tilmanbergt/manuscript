import {isNoShift, type EdgeShift} from './edgeShift';
import {isNoteKind, type NoteKind, type PenEditKind} from './penEditTags';
import type {Rect} from './textboxModel';

/**
 * The stored pen edits (technical-design-pen-edits.md §3.3): one small index of every entry, and
 * per entry the handwriting it was tagged with. Parsing never throws: an unreadable index is
 * reported as such and the caller keeps the broken file aside.
 */

export const PEN_EDIT_INDEX_VERSION = 1;

/** One handwritten stroke as stored: page-size pixels, x/y pairs flattened. */
export type StoredStroke = {
  thickness: number | null;
  penColor: number | null;
  penType: number | null;
  layerNum: number | null;
  points: number[];
  pressures: number[];
};

export type PageSize = {width: number; height: number};

/** `<id>/strokes.json`: read only for recognition and backups. */
export type PenEditStrokeData = {
  version: number;
  id: string;
  pageSize: PageSize | null;
  strokes: StoredStroke[];
};

/** Why text in brackets waits: no sign after the brackets, or a circle without a mark. */
export type BracketWait = 'noSign' | 'noMark';

/**
 * What a pen edit is paired with. A tagged union so later mark kinds (the caret of
 * technical-design-pen-edits.md §8) need no change to stored entries.
 */
export type PenEditMark =
  | {
      kind: 'replace';
      strikeRect: Rect;
      modifierRects: Rect[];
      /**
       * 'exact' for a strike with two verticals or a slash: the mark says exactly which letters
       * (technical-design-fine-marks.md §3, §4); missing on a loop and on older entries: whole words.
       */
      bounds?: 'exact';
      /** Set for a slash through one letter: `strikeRect` is the slash. */
      slash?: boolean;
      /** The user's own circle for the number, drawn with the mark (§2.2). */
      numberRect?: Rect;
    }
  | {
      kind: 'caret';
      /** The caret stroke's rect at tag time. */
      caretRect: Rect;
      /** Where its tip was: the place in the text. */
      tip: {x: number; y: number};
      /** Where the tip points: 'down' for a V, 'up' for a ∧, 'left' for a <, 'right' for a >. */
      direction: 'down' | 'up' | 'left' | 'right' | 'step';
    };

export type RecognitionStatus = 'waiting' | 'done' | 'empty' | 'failed';

export type PenEditRecognition = {
  status: RecognitionStatus;
  text: string;
  error: string | null;
  ms: number;
  /**
   * The recognizer's answer exactly as the host gave it, before `normalizeRecognizedText`; only
   * with Settings → Diagnostics → "Keep raw recognized text", for Write Diagnostic Data.
   */
  raw?: string;
};

/**
 * `lost`: the entry's badge was not on the page it was last seen on, and it hasn't been found
 * elsewhere yet (pages inserted, deleted or moved; badge erased). It shows nowhere and comes back
 * as soon as a page read finds its badge (technical-design-page-shift-fix.md §2).
 */
export type PenEditState = 'active' | 'applied' | 'dropped' | 'lost';

/** Why an entry is dropped: 'user' for a Drop; null for older entries (dropped by the page sync). */
export type DropReason = 'user' | null;

/**
 * What a comment or an image knows besides its handwriting (technical-design-comments-images.md
 * §2.1). Every field is optional: a note without any belongs to the nearest paragraph by height.
 */
export type NoteInfo = {
  /** The paragraph the user chose: its block id. Missing: the nearest by height (§4). */
  paragraph?: string;
  /** Images: before or after their paragraph. Missing: after. */
  place?: 'before' | 'after';
  /** Comments: checked off. */
  done?: boolean;
};

export type PenEditEntry = {
  id: string;
  kind: PenEditKind;
  notePath: string;
  /** 0-based page the tag icon was last found on. */
  page: number;
  /**
   * The number on the page: given when the text is linked to its mark, counting only the linked
   * texts of the page; null while it has none ("?", technical-design-mark-dialogue.md §4.4).
   */
  number: number | null;
  /** ISO time of the tag. */
  createdAt: string;
  /** The lasso rect at tag time, page pixels. */
  rect: Rect;
  /**
   * Where the snippet's strokes and the tag icon were at tag time (the strokes' recognize rects).
   * Element uuids change with every read, so these and the `userData` written onto the strokes
   * are how the snippet is found again; a move is followed through the icon's shift.
   */
  strokeRects: Rect[];
  iconRect: Rect;
  /** True when the snippet strokes and the mark carry this entry's `userData`. */
  strokesTagged: boolean;
  mark: PenEditMark | null;
  /** True when the picture was saved next to the strokes. */
  hasPicture: boolean;
  recognition: PenEditRecognition;
  correctedText: string | null;
  state: PenEditState;
  /** ISO time the entry was applied or dropped; housekeeping removes it some days after. */
  doneAt?: string | null;
  /** ISO time the entry became `lost`; housekeeping keeps it longer than a done entry. */
  lostAt?: string | null;
  /** Set with `dropped`: a user's Drop is never undone by the page sync. */
  dropReason?: DropReason;
  /**
   * Set while the user is asked to draw or lasso this snippet's mark (Select mark,
   * technical-design-pen-edits-2.md §4): the next tap on a few strokes becomes its mark.
   */
  awaitingMark: AwaitingMark | null;
  /** The user's character nudges of the change's edges (review, §6): one entry per edge. */
  edges: EdgeShift | null;
  /**
   * 'here': the user chose "Insert right here" for text without a usable mark: it goes in as a new
   * paragraph where its handwriting starts (technical-design-fine-marks.md §8). Missing: by its mark.
   */
  placement?: 'here';
  /**
   * Handwriting in brackets `[ ]` (technical-design-bracket-text.md §7) that waits under To decide:
   * no `+` or circle was drawn after the brackets, or a circle had no mark right before the text.
   */
  bracket?: BracketWait;
  /**
   * Here on a mark whose place stayed open (technical-design-mark-dialogue.md §2.7): the review
   * takes the nearest place it found. Part of the user layer, not of the page's fingerprint.
   */
  confirmed?: boolean;
  /** Comments and images only: their paragraph, place and Done. */
  note?: NoteInfo;
  /**
   * A copy (technical-design-copies-and-insert-here.md §1): the entry whose tags this occurrence
   * carries on the page (lasso copy, page copy, note copy keep `userData`). A copy has its own
   * state, page, number place, correction and edges; its recognized text is kept in step with the
   * original's, and its stored strokes and picture are the original's.
   */
  copyOf?: string;
  /**
   * Recognize again was asked on this occurrence: a new text clears its correction; a failed or
   * empty reading leaves it (technical-design-review-speed.md §6.1).
   */
  clearCorrection?: boolean;
  /**
   * Where this occurrence's badge was last seen, when that is not `iconRect` (a copy, or a badge
   * moved on its page): tells two occurrences of one tag on a page apart. `iconRect` stays the
   * tag-time anchor the stored rects are shifted from.
   */
  at?: Rect;
};

/** Where Select mark was started: the tag's result card, or the review (which opens again). */
export type AwaitingMark = {since: string; from: 'tag' | 'review'};

export type PenEditIndex = {version: number; entries: PenEditEntry[]};

export const EMPTY_PEN_EDIT_INDEX: PenEditIndex = {version: PEN_EDIT_INDEX_VERSION, entries: []};

export const WAITING_RECOGNITION: PenEditRecognition = {status: 'waiting', text: '', error: null, ms: 0};

export type ParsedPenEditIndex = {index: PenEditIndex; broken: boolean; dropped: number};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function parseRect(value: unknown): Rect | null {
  if (!isRecord(value)) {
    return null;
  }
  const {left, top, right, bottom} = value;
  return isFiniteNumber(left) && isFiniteNumber(top) && isFiniteNumber(right) && isFiniteNumber(bottom)
    ? {left, top, right, bottom}
    : null;
}

function parseRects(value: unknown): Rect[] {
  return Array.isArray(value) ? value.map(parseRect).filter((rect): rect is Rect => rect !== null) : [];
}

function parseMark(value: unknown): PenEditMark | null {
  if (!isRecord(value)) {
    return null;
  }
  if (value.kind === 'caret') {
    const caretRect = parseRect(value.caretRect);
    const tip = isRecord(value.tip) && isFiniteNumber(value.tip.x) && isFiniteNumber(value.tip.y) ? {x: value.tip.x, y: value.tip.y} : null;
    const direction =
      value.direction === 'up' ||
      value.direction === 'down' ||
      value.direction === 'left' ||
      value.direction === 'right' ||
      value.direction === 'step'
        ? value.direction
        : null;
    return caretRect && tip && direction ? {kind: 'caret', caretRect, tip, direction} : null;
  }
  if (value.kind !== 'replace') {
    return null;
  }
  const strikeRect = parseRect(value.strikeRect);
  if (!strikeRect) {
    return null;
  }
  const numberRect = parseRect(value.numberRect);
  return {
    kind: 'replace',
    strikeRect,
    modifierRects: parseRects(value.modifierRects),
    ...(value.bounds === 'exact' ? {bounds: 'exact' as const} : {}),
    ...(value.slash === true ? {slash: true} : {}),
    ...(numberRect ? {numberRect} : {}),
  };
}

function parseRecognition(value: unknown): PenEditRecognition {
  if (!isRecord(value)) {
    return WAITING_RECOGNITION;
  }
  const statuses: RecognitionStatus[] = ['waiting', 'done', 'empty', 'failed'];
  const status = statuses.includes(value.status as RecognitionStatus) ? (value.status as RecognitionStatus) : 'waiting';
  return {
    status,
    text: isString(value.text) ? value.text : '',
    error: isString(value.error) ? value.error : null,
    ms: isFiniteNumber(value.ms) ? value.ms : 0,
    ...(isString(value.raw) ? {raw: value.raw} : {}),
  };
}

/** One entry, or null when a required field is missing or wrong. */
export function parsePenEditEntry(value: unknown): PenEditEntry | null {
  if (!isRecord(value)) {
    return null;
  }
  const rect = parseRect(value.rect);
  // An unknown kind (from a newer build, or bad data) is kept as text without a mark ("?").
  const kind: PenEditKind =
    value.kind === 'replacement' || value.kind === 'insertion' || value.kind === 'unpaired' || (isString(value.kind) && isNoteKind(value.kind))
      ? (value.kind as PenEditKind)
      : 'unpaired';
  if (
    !isString(value.id) ||
    !isString(value.notePath) ||
    !isFiniteNumber(value.page) ||
    !rect
  ) {
    return null;
  }
  const states: PenEditState[] = ['active', 'applied', 'dropped', 'lost'];
  return {
    id: value.id,
    kind,
    notePath: value.notePath,
    page: value.page,
    // Text without a mark has no number: entries stored with one are read as "?". Notes have none.
    number: kind !== 'unpaired' && !isNoteKind(kind) && isFiniteNumber(value.number) ? value.number : null,
    createdAt: isString(value.createdAt) ? value.createdAt : '',
    rect,
    strokeRects: parseRects(value.strokeRects),
    iconRect: parseRect(value.iconRect) ?? rect,
    strokesTagged: value.strokesTagged === true,
    mark: isNoteKind(kind) ? null : parseMark(value.mark),
    hasPicture: value.hasPicture === true,
    recognition: parseRecognition(value.recognition),
    correctedText: isString(value.correctedText) ? value.correctedText : null,
    state: states.includes(value.state as PenEditState) ? (value.state as PenEditState) : 'active',
    doneAt: isString(value.doneAt) ? value.doneAt : null,
    // Written only when set, so entries without them read back unchanged.
    ...(isString(value.lostAt) ? {lostAt: value.lostAt} : {}),
    ...(value.dropReason === 'user' ? {dropReason: 'user' as const} : {}),
    awaitingMark: parseAwaitingMark(value.awaitingMark),
    edges: parseEdges(value.edges),
    ...(value.placement === 'here' ? {placement: 'here' as const} : {}),
    ...(value.bracket === 'noSign' || value.bracket === 'noMark' ? {bracket: value.bracket} : {}),
    ...(value.confirmed === true ? {confirmed: true} : {}),
    ...(isNoteKind(kind) ? {note: parseNoteInfo(value.note)} : {}),
    ...(isString(value.copyOf) && value.copyOf ? {copyOf: value.copyOf} : {}),
    ...(value.clearCorrection === true ? {clearCorrection: true} : {}),
    ...(parseRect(value.at) ? {at: parseRect(value.at) as Rect} : {}),
  };
}

/** The id the occurrence's elements carry on the page: the original's for a copy. */
export function tagId(entry: Pick<PenEditEntry, 'id' | 'copyOf'>): string {
  return entry.copyOf ?? entry.id;
}

/** The id whose folder holds the stored strokes and picture: the original's for a copy. */
export const storageId = tagId;

/** The original's id from an entry id alone: a copy's id is `<original id>-c<n>`. */
export function originalIdOf(id: string): string {
  return id.replace(/-c\d+$/, '');
}

/** Where the occurrence's badge is expected: where it was last seen, else where it was tagged. */
export function badgeAnchor(entry: Pick<PenEditEntry, 'at' | 'iconRect'>): Rect {
  return entry.at ?? entry.iconRect;
}

/** The next free copy id of a tag: `<id>-c1`, `<id>-c2`, … */
export function nextCopyId(index: PenEditIndex, original: string, taken: ReadonlySet<string> = new Set()): string {
  const used = new Set([...index.entries.map(entry => entry.id), ...taken]);
  let n = 1;
  while (used.has(`${original}-c${n}`)) {
    n += 1;
  }
  return `${original}-c${n}`;
}

/**
 * A new copy of an occurrence, found at `at` on a page: it works like the one it was copied from
 * (kind, mark, number, recognized text, correction, edges, placement, note), active, waiting for
 * nothing.
 */
export function newCopyEntry(
  from: PenEditEntry,
  copy: {id: string; notePath: string; page: number; at: Rect | null; now: string},
): PenEditEntry {
  const rest: PenEditEntry = {...from};
  delete rest.lostAt;
  delete rest.dropReason;
  delete rest.at;
  return {
    ...rest,
    id: copy.id,
    copyOf: tagId(from),
    notePath: copy.notePath,
    page: copy.page,
    createdAt: copy.now,
    state: 'active',
    doneAt: null,
    awaitingMark: null,
    ...(copy.at ? {at: copy.at} : {}),
  };
}

/**
 * Recognize again (technical-design-review-speed.md §6.1): the tag waits to be recognized, but keeps
 * its text and every correction until a new text arrives; the occurrence asked on is marked so its
 * correction gives way to a new text.
 */
export function askRecognizeAgain(index: PenEditIndex, id: string): PenEditIndex {
  const asked = index.entries.find(entry => entry.id === id);
  if (!asked) {
    return index;
  }
  const tag = tagId(asked);
  return {
    version: PEN_EDIT_INDEX_VERSION,
    entries: index.entries.map(entry =>
      tagId(entry) !== tag
        ? entry
        : {
            ...entry,
            recognition: {...entry.recognition, status: 'waiting', error: null},
            ...(entry.id === id ? {clearCorrection: true} : {}),
          },
    ),
  };
}

/**
 * A reading stored for a tag (on the original and every copy). A new text replaces the earlier one
 * and clears the correction where Recognize again was asked. A failed or empty reading never
 * replaces an earlier text: that stays, and `keptEarlier` says so.
 */
export function storeTagReading(
  index: PenEditIndex,
  tag: string,
  reading: PenEditRecognition,
): {index: PenEditIndex; keptEarlier: boolean} {
  const own = index.entries.filter(entry => tagId(entry) === tag);
  const earlier = own.find(entry => entry.recognition.text)?.recognition.text ?? '';
  const keep = reading.status !== 'done' && earlier !== '';
  const recognition: PenEditRecognition = keep ? {status: 'done', text: earlier, error: null, ms: reading.ms} : reading;
  return {
    keptEarlier: keep,
    index: {
      version: PEN_EDIT_INDEX_VERSION,
      entries: index.entries.map(entry => {
        if (tagId(entry) !== tag) {
          return entry;
        }
        const next: PenEditEntry = {...entry, recognition};
        if (entry.clearCorrection) {
          delete next.clearCorrection;
          if (!keep) {
            next.correctedText = null;
          }
        }
        return next;
      }),
    },
  };
}

/**
 * Tagging handwriting again that belonged to a dropped or lost tagged text
 * (technical-design-review-speed.md §6.3): when every handwriting stroke carries the tag of that one
 * earlier text and their number matches, the new entry takes over its recognized text (the
 * original's, shared by all copies) and the correction of the occurrence nearest to the new lasso.
 * `strokeTags`: the tag id on each handwriting stroke, null for an untagged one. Null: nothing to
 * take over.
 */
export function inheritedText(
  index: PenEditIndex,
  strokeTags: Array<string | null>,
  at: {notePath: string; page: number; rect: Rect},
): {recognition: PenEditRecognition; correctedText: string | null} | null {
  const tag = strokeTags[0];
  if (!tag || strokeTags.some(item => item !== tag)) {
    return null;
  }
  const earlier = index.entries.filter(
    entry =>
      tagId(entry) === tag &&
      (entry.state === 'dropped' || entry.state === 'lost') &&
      entry.strokeRects.length === strokeTags.length &&
      (entry.recognition.status === 'done' || entry.correctedText !== null),
  );
  if (earlier.length === 0) {
    return null;
  }
  const centre = (rect: Rect) => ({x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2});
  const distance = (entry: PenEditEntry) => {
    if (entry.notePath !== at.notePath || entry.page !== at.page) {
      return Number.MAX_SAFE_INTEGER;
    }
    const a = centre(entry.rect);
    const b = centre(at.rect);
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const nearest = [...earlier].sort((a, b) => distance(a) - distance(b))[0];
  const original = index.entries.find(entry => entry.id === tag && entry.recognition.status === 'done');
  const recognition = original?.recognition ?? (nearest.recognition.status === 'done' ? nearest.recognition : WAITING_RECOGNITION);
  return {recognition, correctedText: nearest.correctedText};
}

/** A note's info; anything unreadable is left out, so the defaults apply. */
export function parseNoteInfo(value: unknown): NoteInfo {
  if (!isRecord(value)) {
    return {};
  }
  return {
    ...(isString(value.paragraph) && value.paragraph ? {paragraph: value.paragraph} : {}),
    ...(value.place === 'before' || value.place === 'after' ? {place: value.place} : {}),
    ...(value.done === true ? {done: true} : {}),
  };
}

/** Where an image goes next to its paragraph: after it unless the user chose before. */
export function notePlace(entry: Pick<PenEditEntry, 'note'>): 'before' | 'after' {
  return entry.note?.place ?? 'after';
}

/** Edge nudges: a list of character counts; entries from before 1–3 edges were `{start, end}`. */
function parseEdges(value: unknown): EdgeShift | null {
  const edges = Array.isArray(value)
    ? value
    : isRecord(value)
    ? [value.start, value.end]
    : null;
  if (!edges || !edges.every(isFiniteNumber)) {
    return null;
  }
  return isNoShift(edges as number[]) ? null : (edges as number[]);
}

function parseAwaitingMark(value: unknown): AwaitingMark | null {
  if (!isRecord(value) || !isString(value.since) || (value.from !== 'tag' && value.from !== 'review')) {
    return null;
  }
  return {since: value.since, from: value.from};
}

/**
 * The index file's text -> entries. A missing file (null) is an empty index; text that isn't an
 * index of a known version is `broken` (the caller keeps it aside and starts a new one). Single
 * unreadable entries are dropped and counted.
 */
export function parsePenEditIndex(json: string | null): ParsedPenEditIndex {
  if (json === null || json.trim() === '') {
    return {index: {...EMPTY_PEN_EDIT_INDEX, entries: []}, broken: false, dropped: 0};
  }
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    // silent: reported to the caller as broken
    return {index: {...EMPTY_PEN_EDIT_INDEX, entries: []}, broken: true, dropped: 0};
  }
  if (!isRecord(raw) || raw.version !== PEN_EDIT_INDEX_VERSION || !Array.isArray(raw.entries)) {
    return {index: {...EMPTY_PEN_EDIT_INDEX, entries: []}, broken: true, dropped: 0};
  }
  const entries: PenEditEntry[] = [];
  let dropped = 0;
  for (const item of raw.entries) {
    const entry = parsePenEditEntry(item);
    if (entry) {
      entries.push(entry);
    } else {
      dropped += 1;
    }
  }
  return {index: {version: PEN_EDIT_INDEX_VERSION, entries}, broken: false, dropped};
}

export function serializePenEditIndex(index: PenEditIndex): string {
  return JSON.stringify({version: PEN_EDIT_INDEX_VERSION, entries: index.entries});
}

/** Adds the entry, replacing one with the same id. */
export function upsertPenEdit(index: PenEditIndex, entry: PenEditEntry): PenEditIndex {
  const others = index.entries.filter(existing => existing.id !== entry.id);
  return {version: PEN_EDIT_INDEX_VERSION, entries: [...others, entry]};
}

/** Changes one entry; an unknown id leaves the index as it is. */
export function updatePenEdit(
  index: PenEditIndex,
  id: string,
  change: (entry: PenEditEntry) => PenEditEntry,
): PenEditIndex {
  return {
    version: PEN_EDIT_INDEX_VERSION,
    entries: index.entries.map(entry => (entry.id === id ? change(entry) : entry)),
  };
}

/** Caret rects of the active insertions on a page: a caret pairs with one snippet only. */
export function takenCaretRects(index: PenEditIndex, notePath: string, page: number): Rect[] {
  return activePenEditsOnPage(index, notePath, page)
    .map(entry => (entry.mark?.kind === 'caret' ? entry.mark.caretRect : null))
    .filter((rect): rect is Rect => rect !== null);
}

/** Active entries of one note page. */
export function activePenEditsOnPage(index: PenEditIndex, notePath: string, page: number): PenEditEntry[] {
  return index.entries.filter(entry => entry.state === 'active' && entry.notePath === notePath && entry.page === page);
}

/** Strike rects of the active replacements on a page: a strike pairs with one snippet only. */
export function takenStrikeRects(index: PenEditIndex, notePath: string, page: number): Rect[] {
  return activePenEditsOnPage(index, notePath, page)
    .map(entry => (entry.mark?.kind === 'replace' ? entry.mark.strikeRect : null))
    .filter((rect): rect is Rect => rect !== null);
}

/** The text a pen edit puts into the note: the correction if there is one, else the recognition. */
export function penEditText(entry: PenEditEntry): string {
  if (entry.correctedText !== null) {
    return entry.correctedText;
  }
  return entry.recognition.status === 'done' ? entry.recognition.text : '';
}

/**
 * How long a snippet waits for its mark after Select mark. Later, a tap on a few strokes is an
 * ordinary new tag again: reading it as a mark long after the request would surprise the user.
 */
export const AWAIT_MARK_MS = 5 * 60 * 1000;

/** The most strokes a lasso may hold to be read as the waiting snippet's mark. */
export const MAX_DECLARED_MARK_STROKES = 3;

/**
 * `id` waits for its mark from now on; every other entry stops waiting (only one snippet waits at
 * a time, so the next mark can't be meant for another).
 */
export function setAwaitingMark(
  index: PenEditIndex,
  id: string,
  from: AwaitingMark['from'],
  now: Date,
): PenEditIndex {
  return {
    ...index,
    entries: index.entries.map(entry =>
      entry.id === id
        ? {...entry, awaitingMark: {since: now.toISOString(), from}}
        : entry.awaitingMark
          ? {...entry, awaitingMark: null}
          : entry,
    ),
  };
}

/**
 * "Insert right here" (technical-design-fine-marks.md §8): the text goes in as a new paragraph
 * where its handwriting starts, as an insertion; it stops waiting for a mark.
 */
export function placedHere(entry: PenEditEntry): PenEditEntry {
  return {...entry, kind: 'insertion', placement: 'here', awaitingMark: null};
}

/** The active entry of this page still waiting for its mark, if its wait hasn't run out. */
export function awaitingEntry(
  index: PenEditIndex,
  notePath: string,
  page: number,
  now: Date,
): PenEditEntry | null {
  return (
    index.entries.find(entry => {
      if (
        !entry.awaitingMark ||
        entry.state !== 'active' ||
        entry.notePath !== notePath ||
        entry.page !== page
      ) {
        return false;
      }
      const since = Date.parse(entry.awaitingMark.since);
      return Number.isFinite(since) && now.getTime() - since >= 0 && now.getTime() - since <= AWAIT_MARK_MS;
    }) ?? null
  );
}

/** The numbers of the page's linked texts; the next link gets one more than the highest. */
export function linkedNumbersOnPage(index: PenEditIndex, notePath: string, page: number): number[] {
  return activePenEditsOnPage(index, notePath, page)
    .map(entry => entry.number)
    .filter((number): number is number => number !== null);
}

/** The text is linked to its mark: it takes the mark, its kind and its number, and stops waiting. */
export function linkPenEdit(index: PenEditIndex, id: string, mark: PenEditMark, number: number): PenEditIndex {
  return updatePenEdit(index, id, entry => ({
    ...entry,
    kind: kindOfMark(mark),
    mark,
    number,
    awaitingMark: null,
    placement: undefined,
    confirmed: undefined,
  }));
}

/** The snippet's kind follows from its mark. */
export function kindOfMark(mark: PenEditMark | null): PenEditKind {
  if (!mark) {
    return 'unpaired';
  }
  return mark.kind === 'replace' ? 'replacement' : 'insertion';
}

/** What a sidemark without a link can become: text without a mark ("?"), a comment, an image. */
export type SidemarkKind = 'unpaired' | NoteKind;

/**
 * Whether a sidemark can change between "?", comment and image (technical-design-comments-images.md
 * §3.3): only while it is linked to no mark. A number on the page means linked, and stays.
 */
export function canConvertSidemark(entry: PenEditEntry): boolean {
  return entry.state === 'active' && entry.mark === null && entry.number === null;
}

/**
 * The entry as `kind`: no number, no mark, no wait for a mark, no place of its own. A note keeps
 * the paragraph the user chose (and an image its place, a comment its Done); "?" has no note.
 * Its strokes keep their tags, so the review keeps taking them out of the marks.
 */
export function convertSidemarkEntry(entry: PenEditEntry, kind: SidemarkKind): PenEditEntry {
  const converted: PenEditEntry = {...entry, kind, number: null, mark: null, awaitingMark: null, edges: null};
  delete converted.note;
  delete converted.placement;
  delete converted.confirmed;
  if (kind === 'unpaired') {
    return converted;
  }
  const kept = entry.note ?? {};
  return {
    ...converted,
    note: {
      ...(kept.paragraph ? {paragraph: kept.paragraph} : {}),
      ...(kind === 'image' && kept.place ? {place: kept.place} : {}),
      ...(kind === 'comment' && kept.done ? {done: true} : {}),
    },
  };
}
