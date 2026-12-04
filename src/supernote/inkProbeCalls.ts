import {ElementDataAccessor, ElementPointDataType, PluginCommAPI, PluginFileAPI, PluginManager, PluginNoteAPI, type Element} from 'sn-plugin-lib';
import {isProbeUserData, probeUserData, type PageStroke} from '../domain/inkProbe';
import type {ExistenceAnswer, ExistenceProbe, XY} from '../domain/penUpBuffer';
import type {PageSize, StoredStroke} from '../domain/penEditModel';
import {buildStrokes} from './strokeRecognition';
import {ELEMENT_TYPE_GEO, ELEMENT_TYPE_STROKE, MAIN_LAYER, type Point} from '../domain/textboxModel';
import {readPageElements, recycleElements} from './noteElements';
import {sdkErrorText, type SdkResponse} from './sdkResult';
import {recycleByUuid} from './sdkElements';

/**
 * The host calls of the ink timing probe's runs (technical-design-ink-timing-probe.md §4): one
 * small tagged square in the page's top-left corner, inserted, changed, deleted; saving; reading
 * the page's strokes for the audit; closing and showing the plugin view. Each returns an error text
 * instead of throwing, so a run records a failed call and goes on.
 */

const PROBE_PEN = {penColor: 0x00, penType: 10, penWidth: 100};
/** The square: small and in the margin, away from text and marks. */
const PROBE_BOX = {left: 12, top: 12, size: 14};

function square(shift: number): Point[] {
  const {left, top, size} = PROBE_BOX;
  const x = left + shift;
  return [
    {x, y: top},
    {x: x + size, y: top},
    {x: x + size, y: top + size},
    {x, y: top + size},
    {x, y: top},
  ];
}

const errorText = (caught: unknown) => (caught instanceof Error ? caught.message : String(caught));

/** Inserts one probe square on `page` of the open note (no save). */
export async function insertProbeSquare(page: number, runId: string, shift = 0): Promise<string | null> {
  let built: Element[] = [];
  try {
    const created = (await PluginCommAPI.createElement(ELEMENT_TYPE_GEO)) as SdkResponse<Element>;
    if (!created?.success || !created.result) {
      return 'createElement: ' + sdkErrorText(created, 'failed');
    }
    const element = created.result;
    built = [element];
    element.pageNum = page;
    element.layerNum = MAIN_LAYER;
    element.userData = probeUserData(runId);
    element.geometry = {...(element.geometry ?? {}), ...PROBE_PEN, type: 'GEO_polygon', points: square(shift)} as Element['geometry'];
    const response = (await PluginCommAPI.insertPageElements(built, page, null)) as SdkResponse<boolean>;
    return response?.success ? null : 'insertPageElements: ' + sdkErrorText(response, 'failed');
  } catch (caught) {
    return errorText(caught);
  } finally {
    recycleByUuid(built);
  }
}

/** The page's probe elements as read from the file (the caller recycles them). */
export async function readProbeElements(notePath: string, page: number): Promise<Element[]> {
  const elements = await readPageElements(notePath, page, `Could not read page ${page + 1}.`);
  const probes = elements.filter(element => isProbeUserData(element.userData));
  await recycleElements(elements.filter(element => !isProbeUserData(element.userData)));
  return probes;
}

/** Moves a probe square by one pixel back and forth (`modifyPageElements`, no save). */
export async function nudgeProbeSquare(element: Element, page: number, step: number): Promise<string | null> {
  try {
    element.geometry = {...(element.geometry ?? {}), points: square(step % 2)} as Element['geometry'];
    const response = (await PluginCommAPI.modifyPageElements([element], page, null)) as SdkResponse<number[]>;
    return response?.success ? null : 'modifyPageElements: ' + sdkErrorText(response, 'failed');
  } catch (caught) {
    return errorText(caught);
  }
}

/** Deletes every probe element of the page (all runs) and saves. */
export async function removeProbeElements(notePath: string, page: number): Promise<{removed: number; error: string | null}> {
  let probes: Element[] = [];
  try {
    const saved = await saveNote();
    if (saved) {
      return {removed: 0, error: saved};
    }
    probes = await readProbeElements(notePath, page);
    const nums = probes.map(element => element.numInPage).filter((value): value is number => typeof value === 'number');
    if (nums.length === 0) {
      return {removed: 0, error: null};
    }
    const response = (await PluginCommAPI.deletePageElements(nums, page, null)) as SdkResponse<boolean>;
    if (!response?.success) {
      return {removed: 0, error: 'deletePageElements: ' + sdkErrorText(response, 'failed')};
    }
    return {removed: nums.length, error: await saveNote()};
  } catch (caught) {
    return {removed: 0, error: errorText(caught)};
  } finally {
    await recycleElements(probes);
  }
}

/** `saveCurrentNote`; null when it worked. */
export async function saveNote(): Promise<string | null> {
  try {
    const response = (await PluginNoteAPI.saveCurrentNote()) as SdkResponse<boolean>;
    return response?.success && response.result !== false ? null : 'saveCurrentNote: ' + sdkErrorText(response, 'failed');
  } catch (caught) {
    return errorText(caught);
  }
}

/** One read of the page file, as the W4 run does it; null when it worked. */
export async function readPageOnce(notePath: string, page: number): Promise<string | null> {
  let elements: Element[] = [];
  try {
    elements = await readPageElements(notePath, page, `Could not read page ${page + 1}.`);
    return null;
  } catch (caught) {
    return errorText(caught);
  } finally {
    await recycleElements(elements);
  }
}

/** The page's pen strokes as the file has them, for the audit. */
export async function readPageStrokes(notePath: string, page: number): Promise<PageStroke[]> {
  let elements: Element[] = [];
  try {
    elements = await readPageElements(notePath, page, `Could not read page ${page + 1}.`);
    return elements
      .filter(element => element.type === ELEMENT_TYPE_STROKE)
      .map(element => {
        const result = element.recognizeResult;
        const rect =
          result && typeof result.up_left_point_x === 'number'
            ? {left: result.up_left_point_x, top: result.up_left_point_y, right: result.down_right_point_x, bottom: result.down_right_point_y}
            : null;
        return {uuid: element.uuid ?? null, numInPage: typeof element.numInPage === 'number' ? element.numInPage : null, rect};
      });
  } finally {
    await recycleElements(elements);
  }
}

export async function closePluginView(): Promise<void> {
  try {
    await PluginManager.closePluginView();
  } catch (error) {
    console.warn('[InkProbe] view not closed', String(error));
  }
}

export async function showPluginView(): Promise<void> {
  try {
    await PluginManager.showPluginView();
  } catch (error) {
    console.warn('[InkProbe] view not shown', String(error));
  }
}

/** What reading a pen-up's sample points gave (technical-design-ink-timing-probe.md §11). */
export type PenUpPoints = {uuid: string; count: number | null; first: Array<{x: number; y: number}>; ms: number; error: string | null};

/**
 * The sample points of a stroke known only from its pen-up: an accessor built from the uuid, the
 * way the SDK builds them for elements it reads (`transformElement`). Only the count and the first
 * three points.
 */
export async function readPenUpPoints(uuid: string): Promise<PenUpPoints> {
  const start = Date.now();
  try {
    const accessor = new ElementDataAccessor<{x: number; y: number}>(uuid, ElementPointDataType.STROKE_SAMPLE_POINT, 'point');
    const count = await accessor.size();
    const first = count > 0 ? await accessor.getRange(0, Math.min(3, count)) : [];
    return {
      uuid,
      count,
      first: first.filter(point => typeof point?.x === 'number' && typeof point?.y === 'number').map(point => ({x: point.x, y: point.y})),
      ms: Date.now() - start,
      error: null,
    };
  } catch (caught) {
    return {uuid, count: null, first: [], ms: Date.now() - start, error: errorText(caught)};
  }
}

/** `getPenInfo` and `canHandwrite` as JSON text, or the error. */
export async function readPenInfo(): Promise<{info: string | null; canHandwrite: string | null; error: string | null}> {
  try {
    const [pen, handwrite] = await Promise.all([PluginCommAPI.getPenInfo(), PluginCommAPI.canHandwrite()]);
    return {info: JSON.stringify(pen ?? null), canHandwrite: JSON.stringify(handwrite ?? null), error: null};
  } catch (caught) {
    return {info: null, canHandwrite: null, error: errorText(caught)};
  }
}


async function timedProbe(
  method: string,
  work: () => Promise<{answers: ExistenceAnswer[]; value?: number | null; got?: string[]}>,
): Promise<ExistenceProbe> {
  const start = Date.now();
  try {
    const result = await work();
    return {method, ms: Date.now() - start, ...result};
  } catch (caught) {
    return {method, ms: Date.now() - start, answers: [], error: errorText(caught)};
  }
}

/**
 * Asks NOTE in five cheap ways whether each stroke (uuid and number on the page) is still there,
 * timing each: the page's element numbers, its element count (no answer per stroke), one element
 * by number, the SDK's element cache by uuid, the stroke's points by uuid. Reads only.
 */
/** The open note's path (`getCurrentFilePath`), or null. */
export async function readCurrentNotePath(): Promise<string | null> {
  try {
    const response = (await PluginCommAPI.getCurrentFilePath()) as SdkResponse<string>;
    return response?.success && typeof response.result === 'string' ? response.result : null;
  } catch {
    return null;
  }
}

/** The page's element numbers (`getElementNumList`) and how long the read took. */
export async function readNumList(notePath: string, page: number): Promise<{nums: number[] | null; ms: number; error: string | null}> {
  const start = Date.now();
  try {
    const response = (await PluginFileAPI.getElementNumList(notePath, page)) as SdkResponse<number[]>;
    if (!response?.success || !Array.isArray(response.result)) {
      return {nums: null, ms: Date.now() - start, error: sdkErrorText(response, 'getElementNumList failed')};
    }
    return {nums: response.result, ms: Date.now() - start, error: null};
  } catch (caught) {
    return {nums: null, ms: Date.now() - start, error: errorText(caught)};
  }
}

/** `canHandwrite` alone: false while the lasso is active or the plugin view is shown (§11). */
export async function readCanHandwrite(): Promise<boolean | null> {
  try {
    const response = (await PluginCommAPI.canHandwrite()) as SdkResponse<boolean>;
    return response?.success && typeof response.result === 'boolean' ? response.result : null;
  } catch {
    return null;
  }
}

export async function probeExistence(notePath: string, page: number, strokes: Array<{uuid: string | null; numInPage: number | null}>): Promise<ExistenceProbe[]> {
  const probes: ExistenceProbe[] = [];
  probes.push(
    await timedProbe('numList', async () => {
      const response = (await PluginFileAPI.getElementNumList(notePath, page)) as SdkResponse<number[]>;
      if (!response?.success || !Array.isArray(response.result)) {
        throw new Error(sdkErrorText(response, 'getElementNumList failed'));
      }
      const nums = new Set(response.result);
      return {answers: strokes.map(stroke => (stroke.numInPage === null ? 'error' : nums.has(stroke.numInPage) ? 'present' : 'absent')), value: nums.size};
    }),
  );
  probes.push(
    await timedProbe('count', async () => {
      const response = (await PluginFileAPI.getElementCounts(notePath, page)) as SdkResponse<number>;
      if (!response?.success) {
        throw new Error(sdkErrorText(response, 'getElementCounts failed'));
      }
      return {answers: [], value: typeof response.result === 'number' ? response.result : null};
    }),
  );
  probes.push(
    await timedProbe('element', async () => {
      const answers: ExistenceAnswer[] = [];
      const got: string[] = [];
      for (const stroke of strokes) {
        if (stroke.numInPage === null) {
          answers.push('error');
          continue;
        }
        const response = (await PluginFileAPI.getElement(notePath, page, stroke.numInPage)) as SdkResponse<Element>;
        const element = response?.success ? response.result ?? null : null;
        answers.push(!response?.success ? 'error' : element && element.uuid === stroke.uuid ? 'present' : 'absent');
        // What came back for the number, to tell "another element" from "another id for the same stroke".
        got.push(element ? `#${stroke.numInPage} → ${String(element.uuid ?? '?').slice(0, 8)} #${element.numInPage ?? '?'} type ${element.type ?? '?'}` : `#${stroke.numInPage} → none`);
        if (element) {
          recycleByUuid([element]);
        }
      }
      return {answers, got};
    }),
  );
  probes.push(
    await timedProbe('cache', async () => {
      const answers: ExistenceAnswer[] = [];
      for (const stroke of strokes) {
        if (!stroke.uuid) {
          answers.push('error');
          continue;
        }
        const response = (await PluginCommAPI.getCacheElement(stroke.uuid)) as SdkResponse<Element>;
        answers.push(response?.success && response.result ? 'present' : response?.success ? 'absent' : 'error');
      }
      return {answers};
    }),
  );
  probes.push(
    await timedProbe('points', async () => {
      const answers: ExistenceAnswer[] = [];
      for (const stroke of strokes) {
        if (!stroke.uuid) {
          answers.push('error');
          continue;
        }
        const read = await readPenUpPoints(stroke.uuid);
        answers.push(read.error ? 'error' : (read.count ?? 0) > 0 ? 'present' : 'absent');
      }
      return {answers};
    }),
  );
  return probes;
}

/** A stroke's points and pressures read at its pen-up (§12), or why not. */
export type PenUpStroke = {points: XY[]; pressures: number[]; ms: number; error: string | null};

export async function readPenUpStroke(uuid: string): Promise<PenUpStroke> {
  const start = Date.now();
  try {
    const points = new ElementDataAccessor<XY>(uuid, ElementPointDataType.STROKE_SAMPLE_POINT, 'point');
    const count = await points.size();
    const read = count > 0 ? await points.getRange(0, count) : [];
    const pressureAccessor = new ElementDataAccessor<number>(uuid, ElementPointDataType.STROKE_PRESSURE_POINT, 'number');
    const pressureCount = await pressureAccessor.size();
    const pressures = pressureCount > 0 ? await pressureAccessor.getRange(0, pressureCount) : [];
    return {
      points: read.filter(point => typeof point?.x === 'number' && typeof point?.y === 'number').map(point => ({x: point.x, y: point.y})),
      pressures: pressures.filter(value => typeof value === 'number'),
      ms: Date.now() - start,
      error: count < 0 ? `size ${count}` : null,
    };
  } catch (caught) {
    return {points: [], pressures: [], ms: Date.now() - start, error: errorText(caught)};
  }
}

/** The page size (`getPageSize`), or null. */
export async function readPageSize(notePath: string, page: number): Promise<PageSize | null> {
  try {
    const response = (await PluginFileAPI.getPageSize(notePath, page)) as SdkResponse<PageSize>;
    return response?.success && response.result ? response.result : null;
  } catch {
    return null;
  }
}

/** Writes one stroke from stored points onto `page` and saves (the repair test, §12). */
export async function insertStoredStroke(stroke: StoredStroke, page: number): Promise<string | null> {
  let built: Element[] = [];
  try {
    built = await buildStrokes([stroke], page);
    const response = (await PluginCommAPI.insertPageElements(built, page, null)) as SdkResponse<boolean>;
    if (!response?.success) {
      return 'insertPageElements: ' + sdkErrorText(response, 'failed');
    }
    return await saveNote();
  } catch (caught) {
    return errorText(caught);
  } finally {
    recycleByUuid(built);
  }
}

/** `reloadFile`; null when it worked. */
export async function reloadNoteFile(): Promise<string | null> {
  try {
    const response = (await PluginCommAPI.reloadFile()) as SdkResponse<boolean>;
    return response?.success ? null : 'reloadFile: ' + sdkErrorText(response, 'failed');
  } catch (caught) {
    return errorText(caught);
  }
}

/** `jumpToPage` to `page`; null when it worked. */
export async function jumpToNotePage(page: number): Promise<string | null> {
  try {
    const response = (await PluginCommAPI.jumpToPage(page)) as SdkResponse<boolean>;
    return response?.success ? null : 'jumpToPage: ' + sdkErrorText(response, 'failed');
  } catch (caught) {
    return errorText(caught);
  }
}
