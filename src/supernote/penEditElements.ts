import {PluginCommAPI, PluginNoteAPI, TextBox, type Element} from 'sn-plugin-lib';
import {NOTE_SYSTEM_FONT_PATH} from '../domain/fontPaths';
import {
  badgeNumberRect,
  boundsOfPoints,
  numberFontSize,
  SNIPPET_NUMBER_FONT_SIZE,
  penEditNumberText,
  penEditUserData,
  parsePenEditUserData,
  snippetSign,
  type PenEditKind,
  type PenEditRole,
} from '../domain/penEditTags';
import {occurrenceItems} from '../domain/penEditOccurrence';
import {canDrawText, glyphPolygons, MARK_GLYPH_MAX_PX, SNIPPET_GLYPH_MAX_PX} from '../domain/digitGlyphs';
import {readPageElements, recycleElements} from './noteElements';
import {ELEMENT_TYPE_GEO, ELEMENT_TYPE_STROKE, MAIN_LAYER, TEXT_TYPE_NORMAL, type Point, type Rect} from '../domain/textboxModel';
import {buildRecognizeRect} from '../domain/markerStrokes';
import {matchByPlace, missingStrokes, type RecordEntry} from '../domain/penUpRecord';
import {sdkErrorText, type SdkResponse} from './sdkResult';
import {recycleByUuid} from './sdkElements';

/**
 * The page elements a pen-edit tag adds (technical-design-pen-edits.md §3.2): the badges (geometry
 * polygons: a circle or a diamond) and the number textboxes inside them, all carrying `userData`. The rules follow
 * Kept GTD's supernote/markIcons.ts: `insertPageElements` (insertGeometry can't carry userData),
 * one retry after error 105, then save the note (unsaved inserts were lost when the note closed).
 * Never throws.
 */

const ICON_PEN = {penColor: 0x00, penType: 10, penWidth: 200};
const BUSY_ERROR = '105';
const RETRY_DELAY_MS = 500;

/** A small textbox in a sign: a number, "?" (text without a mark) or "C" (a comment). */
/** `rect`: the textbox's place; `box`: the ring (or bubble) drawn digits are centred in. */
export type TagNumber = {role: Extract<PenEditRole, 'marknum' | 'snippetnum'>; rect: Rect; box: Rect; text: string};
/** A polygon of the sign: a ring, bubble or frame, or one line of a drawn number. */
export type TagBadge = {role: Extract<PenEditRole, 'snippet' | 'markring' | 'snippetnum' | 'marknum'>; points: Point[]};

export type TagElementsRequest = {
  page: number;
  id: string;
  badges: TagBadge[];
  numbers: TagNumber[];
  /** The tagging step log (technical-design-mark-number-circles.md §10): awaited before each call to NOTE. */
  onStep?: (step: string, data?: Record<string, unknown>) => Promise<void>;
  /**
   * Save the note right before the insert (Ink test setting, technical-design-ink-timing-probe.md
   * §12): what was written up to then can't be dropped by NOTE's reload after the insert.
   */
  saveFirst?: boolean;
  /** Timing test (technical-design-pen-up-record.md §11): the rings, then the numbers, in two inserts. */
  split?: boolean;
  /** Numbers as drawn lines (geometry) instead of text boxes (technical-design-drawn-numbers-and-index.md §3). */
  drawn?: boolean;
};

export type TagElementsResult = {
  placed: boolean;
  retried: boolean;
  saved: boolean;
  error: string | null;
  /** Of insertMs: creating the elements (the last attempt). */
  createMs: number;
  insertMs: number;
  saveMs: number;
};

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

async function create(type: number): Promise<Element> {
  const created = (await PluginCommAPI.createElement(type)) as SdkResponse<Element>;
  if (!created?.success || !created.result) {
    throw new Error('createElement: ' + sdkErrorText(created, 'failed'));
  }
  return created.result;
}

/**
 * All elements of one tag, created one after the other: the host needs `createElement` for every
 * new element, so a template can't be copied. Created at once they saved under 0.1 s on the
 * device, too little to risk concurrent host calls.
 */
async function buildElements(request: TagElementsRequest): Promise<Element[]> {
  const types = [
    ...request.badges.map(() => ELEMENT_TYPE_GEO),
    ...request.numbers.map(() => TEXT_TYPE_NORMAL),
  ];
  const built: Element[] = [];
  try {
    for (const type of types) {
      built.push(await create(type));
    }
  } catch (error) {
    recycleByUuid(built);
    throw error;
  }

  request.badges.forEach((badge, index) => {
    const icon = built[index];
    icon.pageNum = request.page;
    icon.layerNum = MAIN_LAYER;
    icon.userData = penEditUserData(request.id, badge.role);
    icon.geometry = {
      ...(icon.geometry ?? {}),
      ...ICON_PEN,
      type: 'GEO_polygon',
      points: badge.points,
    } as Element['geometry'];
  });

  request.numbers.forEach((number, index) => {
    const element = built[request.badges.length + index];
    element.pageNum = request.page;
    element.layerNum = MAIN_LAYER;
    element.userData = penEditUserData(request.id, number.role);
    const textBox = element.textBox ?? new TextBox();
    textBox.fontSize = numberFontSize(number.role);
    textBox.fontPath = NOTE_SYSTEM_FONT_PATH;
    textBox.textContentFull = number.text;
    textBox.textRect = number.rect;
    textBox.textAlign = 0;
    textBox.textBold = 1;
    textBox.textItalics = 0;
    textBox.textFrameWidthType = 0;
    textBox.textFrameStyle = 0;
    textBox.textEditable = 0;
    textBox.textDigestData = null;
    element.textBox = textBox;
  });
  return built;
}

let lastCreateMs = 0;

async function insertOnce(request: TagElementsRequest): Promise<string | null> {
  const createStart = Date.now();
  const elements = await buildElements(request);
  lastCreateMs = Date.now() - createStart;
  try {
    const response = (await PluginCommAPI.insertPageElements(elements, request.page, null)) as SdkResponse<boolean>;
    return response?.success ? null : 'insertPageElements: ' + sdkErrorText(response, 'failed');
  } finally {
    recycleByUuid(elements);
  }
}

/** The rings, then the numbers, each insert timed in the step log; the first error ends it. */
async function insertInParts(request: TagElementsRequest, onStep: NonNullable<TagElementsRequest['onStep']>): Promise<string | null> {
  const parts: Array<[string, TagElementsRequest]> = [
    ['rings', {...request, numbers: []}],
    ['numbers', {...request, badges: []}],
  ];
  for (const [part, partRequest] of parts) {
    if (partRequest.badges.length + partRequest.numbers.length === 0) {
      continue;
    }
    const start = Date.now();
    const error = await insertOnce(partRequest);
    await onStep('insert.part', {part, ms: Date.now() - start, createMs: lastCreateMs, error});
    if (error) {
      return error;
    }
  }
  return null;
}

async function saveCurrentNote(): Promise<boolean> {
  try {
    const response = (await PluginNoteAPI.saveCurrentNote()) as SdkResponse<boolean>;
    return !!response?.success && response.result !== false;
  } catch (error) {
    console.warn('[PenEditElements] saveCurrentNote threw', String(error));
    return false;
  }
}

/** Puts the badges and the numbers onto `page` of the open note, then saves it. */
/**
 * With `drawn`, the numbers become polygons of their glyphs (one per line, the number's role), put
 * in among the sign's polygons; text no glyph exists for stays a textbox.
 */
export function withDrawnNumbers(request: TagElementsRequest): TagElementsRequest {
  if (!request.drawn) {
    return request;
  }
  const drawable = request.numbers.filter(number => canDrawText(number.text));
  const lines: TagBadge[] = drawable.flatMap(number =>
    glyphPolygons(number.text, number.box, number.role === 'snippetnum' ? SNIPPET_GLYPH_MAX_PX : MARK_GLYPH_MAX_PX).map(points => ({role: number.role, points})),
  );
  return {...request, badges: [...request.badges, ...lines], numbers: request.numbers.filter(number => !drawable.includes(number))};
}

export async function insertTagElements(asked: TagElementsRequest): Promise<TagElementsResult> {
  const request = withDrawnNumbers(asked);
  let retried = false;
  let error: string | null = null;
  const insertStart = Date.now();
  lastCreateMs = 0;
  const onStep = request.onStep ?? (async () => undefined);
  try {
    if (request.saveFirst) {
      await onStep('presave');
      const presaveStart = Date.now();
      const presaved = await saveCurrentNote();
      await onStep('presaved', {saved: presaved, ms: Date.now() - presaveStart});
    }
    await onStep('insert', {
      rings: request.badges.map(badge => ({role: badge.role, points: badge.points.length})),
      numbers: request.numbers.map(number => ({role: number.role, rect: number.rect, text: number.text})),
    });
    error = request.split ? await insertInParts(request, onStep) : await insertOnce(request);
    if (error && error.includes(BUSY_ERROR) && !request.split) {
      retried = true;
      await onStep('insert.retry', {error});
      await sleep(RETRY_DELAY_MS);
      error = await insertOnce(request);
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  }
  const placed = error === null;
  const insertMs = Date.now() - insertStart;
  if (placed) {
    await onStep('save', {insertMs, createMs: lastCreateMs, retried});
  } else {
    await onStep('insert.failed', {error, insertMs});
  }
  const saveStart = Date.now();
  const saved = placed ? await saveCurrentNote() : false;
  const saveMs = Date.now() - saveStart;
  if (placed) {
    console.log('[PenEditElements] placed', JSON.stringify({id: request.id, page: request.page, numbers: request.numbers.length, retried, saved}));
  } else {
    console.warn('[PenEditElements] not placed', JSON.stringify({id: request.id, error}));
  }
  return {placed, retried, saved, error, createMs: lastCreateMs, insertMs, saveMs};
}

/**
 * Writes the tag onto the user's own strokes: the snippet's handwriting and the replace mark.
 * Element uuids don't survive a read, so this `userData` is how the review finds them again.
 * Never throws; `tagged` is false when the host refused (the review then matches by place).
 */
export async function tagUserStrokes(
  page: number,
  id: string,
  strokes: Array<{element: Element; role: Extract<PenEditRole, 'stroke' | 'mark'>}>,
): Promise<{tagged: boolean; error: string | null; ms: number}> {
  const start = Date.now();
  if (strokes.length === 0) {
    return {tagged: true, error: null, ms: 0};
  }
  try {
    strokes.forEach(({element, role}) => {
      element.userData = penEditUserData(id, role);
    });
    const response = (await PluginCommAPI.modifyPageElements(
      strokes.map(item => item.element),
      page,
      null,
    )) as SdkResponse<number[]>;
    const error = response?.success ? null : 'modifyPageElements: ' + sdkErrorText(response, 'failed');
    return {tagged: error === null, error, ms: Date.now() - start};
  } catch (caught) {
    return {tagged: false, error: caught instanceof Error ? caught.message : String(caught), ms: Date.now() - start};
  }
}

/**
 * The elements of one occurrence of a tag on a page: with a copy on the same page, those nearest
 * to the badge expected at `anchor` (technical-design-copies-and-insert-here.md §1.5).
 */
function occurrenceOf(elements: Element[], id: string, anchor: Rect | null): Element[] {
  const tagged = elements.flatMap(element => {
    const tag = parsePenEditUserData(element.userData);
    if (!tag) {
      return [];
    }
    const rect = boundsOfPoints(element.geometry?.points ?? []) ?? (element.textBox?.textRect ? {...element.textBox.textRect} : null) ?? recognizedRect(element);
    return [{item: element, tagId: tag.id, role: tag.role, rect}];
  });
  return occurrenceItems(tagged, id, anchor);
}

function recognizedRect(element: Element): Rect | null {
  const result = element.recognizeResult;
  if (!result || typeof result.up_left_point_x !== 'number') {
    return null;
  }
  return {left: result.up_left_point_x, top: result.up_left_point_y, right: result.down_right_point_x, bottom: result.down_right_point_y};
}

/**
 * Select mark (technical-design-mark-dialogue.md §4.2): the snippet's "?" becomes its number (or
 * back to "?" when the mark couldn't be put on the page). One
 * read of the page's elements finds the snippet's number textbox by its `userData`; its text and
 * width change in place (`modifyPageElements`). Never throws; `error` says why it didn't change.
 */
export async function setSnippetNumber(
  notePath: string,
  page: number,
  id: string,
  number: number | null,
  anchor: Rect | null = null,
): Promise<{changed: boolean; error: string | null}> {
  let elements: Element[] = [];
  try {
    elements = await readPageElements(notePath, page, `Could not read page ${page + 1}.`);
    const own = occurrenceOf(elements, id, anchor);
    const numberParts = own.filter(element => parsePenEditUserData(element.userData)?.role === 'snippetnum');
    const numberBox = numberParts.find(element => element.textBox);
    const badge = own.find(element => parsePenEditUserData(element.userData)?.role === 'snippet');
    const badgeRect = boundsOfPoints(badge?.geometry?.points ?? []);
    if (!numberBox?.textBox && numberParts.length > 0 && badgeRect) {
      return await redrawNumber(page, id, numberParts, badgeRect, number);
    }
    if (!numberBox?.textBox) {
      return {changed: false, error: 'the text\'s "?" is not on the page'};
    }
    numberBox.textBox.textContentFull = penEditNumberText(number);
    if (badgeRect) {
      numberBox.textBox.textRect = badgeNumberRect(badgeRect, number, numberBox.textBox.fontSize ?? SNIPPET_NUMBER_FONT_SIZE);
    }
    const response = (await PluginCommAPI.modifyPageElements([numberBox], page, null)) as SdkResponse<number[]>;
    const error = response?.success ? null : 'modifyPageElements: ' + sdkErrorText(response, 'failed');
    return {changed: error === null, error};
  } catch (caught) {
    return {changed: false, error: caught instanceof Error ? caught.message : String(caught)};
  } finally {
    await recycleElements(elements);
  }
}

/**
 * A drawn number changes (technical-design-drawn-numbers-and-index.md §3.3): its lines are deleted,
 * the new number's lines inserted in the ring (deleting first: inserting renumbers the page), and
 * the note saved. If the new lines can't be inserted, the ring is left without a number and the
 * error returned (an insert that fails here fails before NOTE changes the page).
 */
async function redrawNumber(page: number, id: string, lines: Element[], ring: Rect, number: number | null): Promise<{changed: boolean; error: string | null}> {
  const deleted = (await PluginCommAPI.deletePageElements(lines.map(element => element.numInPage), page, null)) as SdkResponse<boolean>;
  if (!deleted?.success) {
    return {changed: false, error: 'deletePageElements: ' + sdkErrorText(deleted, 'failed')};
  }
  const rect = badgeNumberRect(ring, number, SNIPPET_NUMBER_FONT_SIZE);
  const placed = await insertTagElements({
    page,
    id,
    badges: [],
    numbers: [{role: 'snippetnum', rect, box: ring, text: penEditNumberText(number)}],
    drawn: true,
  });
  return {changed: placed.placed, error: placed.error};
}

/**
 * A sidemark changes between "?", comment and image (technical-design-comments-images.md §3.3):
 * its sign is replaced where it is now (a ring with "?", a bubble with "C", a frame). One read of
 * the page finds the old sign and its text by `userData`; they are deleted, then the new ones
 * inserted (inserting renumbers the page, so never the other way round) and the note saved. If the
 * new sign can't be inserted, the old one is put back. `fallback`: where the sign was tagged, for a
 * sign no longer found. Never throws; `error` says why nothing changed.
 */
export async function replaceSnippetSign(
  notePath: string,
  page: number,
  id: string,
  change: {from: PenEditKind; to: PenEditKind; fallback: Rect; anchor?: Rect | null},
  drawn = false,
): Promise<{changed: boolean; error: string | null}> {
  let elements: Element[] = [];
  try {
    elements = await readPageElements(notePath, page, `Could not read page ${page + 1}.`);
    const own = occurrenceOf(elements, id, change.anchor ?? null).filter(element => {
      const role = parsePenEditUserData(element.userData)?.role;
      return role === 'snippet' || role === 'snippetnum';
    });
    const badge = own.find(element => parsePenEditUserData(element.userData)?.role === 'snippet');
    const box = boundsOfPoints(badge?.geometry?.points ?? []) ?? change.fallback;
    const request = (kind: PenEditKind): TagElementsRequest => {
      const sign = snippetSign(kind, box, null);
      return {
        page,
        id,
        badges: [{role: 'snippet', points: sign.points}],
        numbers: sign.text !== null && sign.textRect && sign.textIn ? [{role: 'snippetnum', rect: sign.textRect, box: sign.textIn, text: sign.text}] : [],
        drawn,
      };
    };
    if (own.length > 0) {
      const response = (await PluginCommAPI.deletePageElements(own.map(element => element.numInPage), page, null)) as SdkResponse<boolean>;
      if (!response?.success) {
        return {changed: false, error: 'deletePageElements: ' + sdkErrorText(response, 'failed')};
      }
    }
    const placed = await insertTagElements(request(change.to));
    if (!placed.placed) {
      const back = own.length > 0 ? await insertTagElements(request(change.from)) : null;
      if (back && !back.placed) {
        console.warn('[PenEditElements] old sign not put back', JSON.stringify({id, error: back.error}));
      }
      return {changed: false, error: placed.error};
    }
    return {changed: true, error: null};
  } catch (caught) {
    return {changed: false, error: caught instanceof Error ? caught.message : String(caught)};
  } finally {
    await recycleElements(elements);
  }
}

/**
 * Drop of a comment or image (technical-design-comments-images.md §5.4): its sign and the sign's
 * text are deleted, and its strokes lose their tag, so they are plain handwriting again. Strokes
 * first (a change in place), then the delete (which renumbers), then save. Never throws.
 */
export async function removeSidemarkTags(
  notePath: string,
  page: number,
  id: string,
  anchor: Rect | null = null,
): Promise<{done: boolean; error: string | null}> {
  let elements: Element[] = [];
  try {
    elements = await readPageElements(notePath, page, `Could not read page ${page + 1}.`);
    const own = occurrenceOf(elements, id, anchor);
    const strokes = own.filter(element => {
      const role = parsePenEditUserData(element.userData)?.role;
      return role === 'stroke' || role === 'mark';
    });
    const signs = own.filter(element => !strokes.includes(element));
    if (strokes.length > 0) {
      strokes.forEach(element => {
        element.userData = '';
      });
      const modified = (await PluginCommAPI.modifyPageElements(strokes, page, null)) as SdkResponse<number[]>;
      if (!modified?.success) {
        return {done: false, error: 'modifyPageElements: ' + sdkErrorText(modified, 'failed')};
      }
    }
    if (signs.length > 0) {
      const deleted = (await PluginCommAPI.deletePageElements(signs.map(element => element.numInPage), page, null)) as SdkResponse<boolean>;
      if (!deleted?.success) {
        return {done: false, error: 'deletePageElements: ' + sdkErrorText(deleted, 'failed')};
      }
    }
    const saved = await saveCurrentNote();
    console.log('[PenEditElements] sidemark untagged', JSON.stringify({id, page, strokes: strokes.length, signs: signs.length, saved}));
    return {done: true, error: null};
  } catch (caught) {
    return {done: false, error: caught instanceof Error ? caught.message : String(caught)};
  } finally {
    await recycleElements(elements);
  }
}

/** What tagging the strokes later did (technical-design-pen-up-record.md §9). */
export type LaterTagResult = {
  wanted: number;
  matched: number;
  tagged: boolean;
  saved: boolean;
  error: string | null;
  ms: number;
  /** Of the `noted` strokes, those not on the page (the loss counter); null when the page wasn't read. */
  missing: Rect[] | null;
};

/**
 * Tags a text's strokes after its signs are on the page: reads the page, finds the lasso's and
 * the mark's strokes by place (the elements read at the tap are no longer valid once the page was
 * renumbered), tags them and saves. Never throws.
 */
export async function tagStrokesByPlace(
  notePath: string,
  page: number,
  id: string,
  wanted: Array<{rect: Rect; role: Extract<PenEditRole, 'stroke' | 'mark'>}>,
  noted: RecordEntry[] = [],
): Promise<LaterTagResult> {
  const start = Date.now();
  let elements: Element[] = [];
  try {
    elements = await readPageElements(notePath, page, 'The page could not be read.');
    const allStrokes = elements
      .filter(element => element.type === ELEMENT_TYPE_STROKE)
      .map(element => ({element, rect: buildRecognizeRect(element.recognizeResult), tagId: parsePenEditUserData(element.userData)?.id ?? null}));
    const missing = missingStrokes(noted, allStrokes.flatMap(stroke => (stroke.rect ? [stroke.rect] : [])));
    const strokes = allStrokes.filter(stroke => stroke.element.layerNum === MAIN_LAYER);
    const found = matchByPlace(strokes, wanted, id);
    if (found.length === 0) {
      return {wanted: wanted.length, matched: 0, tagged: false, saved: false, error: 'no stroke found in its place', ms: Date.now() - start, missing};
    }
    const tagged = await tagUserStrokes(page, id, found.map(item => ({element: item.stroke.element, role: item.role})));
    const saved = tagged.tagged ? await saveCurrentNote() : false;
    return {wanted: wanted.length, matched: found.length, tagged: tagged.tagged, saved, error: tagged.error, ms: Date.now() - start, missing};
  } catch (caught) {
    const error = caught instanceof Error ? caught.message : String(caught);
    return {wanted: wanted.length, matched: 0, tagged: false, saved: false, error, ms: Date.now() - start, missing: null};
  } finally {
    recycleByUuid(elements);
  }
}
