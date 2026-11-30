/**
 * TEMPORARY - Layer experiments (technical-design-page-shift-fix.md §4). Measures and checks the
 * layer API on the device for the page-id design: getLayers on every page, a hidden custom layer
 * on a scratch page added at the end of the note (insert, rename, show/hide, an element on it, the
 * limit of custom layers, delete), the same hidden layer on the current page (does the user's
 * current layer or any element number change?), and the scratch page removed again. Writes its
 * results to EXPORT. It never touches textboxes, strokes or the user's layers. Removed with its
 * button before the next release (RELEASING.md).
 */
import {
  compareNumbers,
  layerExperimentsFileName,
  layersForResult,
  longTestLayerName,
  summarizeSteps,
  timingStats,
  type ExperimentStep,
} from '../domain/layerExperiments';
import {currentLayerId, freeCustomLayerId, isTestLayer, shortRandomId, testLayerName, type PageLayer} from '../domain/layerNames';
import {writeJsonExportFile} from '../storage/exportFile';
import {
  readNoteInfo,
  readNotePageCount,
  readPageElements,
  recycleElements,
  saveCurrentNoteForConsistency,
} from '../supernote/noteElements';
import {
  deletePageLayers,
  getPageLayers,
  insertPageLayer,
  insertProbeGeometry,
  modifyPageLayers,
} from '../supernote/noteLayers';
import {insertNotePages, removeNotePages} from '../supernote/noteTextInsertion';
import {timed} from '../utils/perf';
import {currentVersionLine} from './problemReport';

const MAX_PAGES = 60;

type Run = {
  steps: ExperimentStep[];
  progress: (text: string) => void;
};

/** Runs one step: records its time, what it returned and any error; never throws. */
async function step<T>(
  run: Run,
  id: string,
  title: string,
  work: () => Promise<{ok: boolean; detail?: Record<string, unknown>; value?: T}>,
): Promise<T | undefined> {
  run.progress(`${id}: ${title}…`);
  const start = Date.now();
  try {
    const result = await timed(`layer.${id}`, work);
    run.steps.push({id, title, ok: result.ok, ms: Date.now() - start, ...(result.detail ? {detail: result.detail} : {})});
    return result.value;
  } catch (error) {
    console.warn('[LayerExperiments] step failed', id, String(error));
    run.steps.push({id, title, ok: false, ms: Date.now() - start, error: String(error)});
    return undefined;
  }
}

function skip(run: Run, id: string, title: string, reason: string): void {
  run.steps.push({id, title, ok: null, ms: null, error: reason});
}

async function elementNumbers(notePath: string, page: number): Promise<{nums: number[]; count: number}> {
  const elements = await readPageElements(notePath, page, `Could not read page ${page + 1}.`);
  try {
    return {nums: elements.map(element => element.numInPage), count: elements.length};
  } finally {
    await recycleElements(elements);
  }
}

async function timedLayers(notePath: string, page: number): Promise<{layers: PageLayer[]; ms: number}> {
  const start = Date.now();
  const layers = await getPageLayers(notePath, page);
  return {layers, ms: Date.now() - start};
}

export type LayerExperimentsResult = {path: string; summary: string};

/**
 * Runs X1–X9 on the open note. `keepTestLayer`: the hidden test layer stays on the current page so
 * the user can look at it in the layer panel ("Remove test layers" takes it away).
 */
export async function runLayerExperiments(
  keepTestLayer: boolean,
  onProgress: (text: string) => void,
): Promise<LayerExperimentsResult> {
  const createdAt = new Date().toISOString();
  const run: Run = {steps: [], progress: onProgress};
  const info = await readNoteInfo();
  const {notePath, currentPage, pageCount} = info;

  // X1: every page's layers, and how long each read takes (the cost of a note-wide page-id check).
  await step(run, 'X1', 'getLayers on every page', async () => {
    const pages: Array<{page: number; ms: number; layers: PageLayer[]}> = [];
    for (let page = 0; page < Math.min(pageCount, MAX_PAGES); page++) {
      const {layers, ms} = await timedLayers(notePath, page);
      pages.push({page: page + 1, ms, layers: layersForResult(layers)});
    }
    return {ok: true, detail: {timing: timingStats(pages.map(item => item.ms)), pages}};
  });

  // X2: a scratch page at the end; its default layers.
  const scratch = pageCount;
  const scratchMade = await step(run, 'X2', 'scratch page at the end, its layers', async () => {
    await insertNotePages(notePath, scratch, 1);
    const {layers, ms} = await timedLayers(notePath, scratch);
    return {ok: true, value: true, detail: {page: scratch + 1, pageCount: await readNotePageCount(notePath), layers, getLayersMs: ms}};
  });

  if (scratchMade) {
    await scratchExperiments(run, notePath, scratch);
  } else {
    for (const [id, title] of [
      ['X3', 'hidden layer on the scratch page'],
      ['X4', 'rename to 40 characters, show, hide'],
      ['X5', 'an element on the hidden layer'],
      ['X6', 'custom layers until refused'],
      ['X7', 'delete the test layers'],
    ]) {
      skip(run, id, title, 'no scratch page');
    }
  }

  await currentPageExperiment(run, notePath, currentPage, keepTestLayer);

  // X9: the scratch page goes again.
  if (scratchMade) {
    await step(run, 'X9', 'remove the scratch page', async () => {
      await removeNotePages(notePath, [scratch]);
      const after = await readNotePageCount(notePath);
      return {ok: after === pageCount, detail: {pageCountBefore: pageCount, pageCountAfter: after}};
    });
  } else {
    skip(run, 'X9', 'remove the scratch page', 'no scratch page');
  }

  await step(run, 'save', 'save the note', async () => {
    await saveCurrentNoteForConsistency('the end of the layer experiments');
    return {ok: true};
  });

  const summary = summarizeSteps(run.steps);
  const path = await writeJsonExportFile(layerExperimentsFileName(createdAt), {
    kind: 'manuscript-layer-experiments',
    version: 1,
    createdAt,
    plugin: currentVersionLine(),
    note: {pageCount, currentPage: currentPage + 1, keepTestLayer},
    summary,
    steps: run.steps,
  });
  console.log('[LayerExperiments] done', summary);
  return {path, summary};
}

/** X3–X7 on the scratch page. */
async function scratchExperiments(run: Run, notePath: string, page: number): Promise<void> {
  const name = testLayerName();
  const layer = await step<PageLayer>(run, 'X3', 'hidden layer on the scratch page', async () => {
    const before = await getPageLayers(notePath, page);
    const layerId = freeCustomLayerId(before);
    if (layerId === null) {
      return {ok: false, detail: {before, reason: 'no free custom layer id'}};
    }
    const wanted: PageLayer = {layerId, name, isVisible: false, isCurrentLayer: false};
    await insertPageLayer(notePath, page, wanted);
    const after = await getPageLayers(notePath, page);
    const found = after.find(item => item.name === name) ?? null;
    return {
      ok: !!found && !found.isVisible && currentLayerId(after) === currentLayerId(before),
      value: found ?? undefined,
      detail: {wanted, found, before, after, currentBefore: currentLayerId(before), currentAfter: currentLayerId(after)},
    };
  });
  if (!layer) {
    for (const [id, title] of [
      ['X4', 'rename to 40 characters, show, hide'],
      ['X5', 'an element on the hidden layer'],
    ]) {
      skip(run, id, title, 'no test layer');
    }
  } else {
    await step(run, 'X4', 'rename to 40 characters, show, hide', async () => {
      const long = longTestLayerName(name);
      await modifyPageLayers(notePath, page, [{...layer, name: long, isVisible: true}]);
      const shown = (await getPageLayers(notePath, page)).find(item => item.layerId === layer.layerId) ?? null;
      await modifyPageLayers(notePath, page, [{...layer, isVisible: false}]);
      const hidden = (await getPageLayers(notePath, page)).find(item => item.layerId === layer.layerId) ?? null;
      return {
        ok: shown?.name === long && shown.isVisible && hidden?.name === name && !hidden.isVisible,
        detail: {long, shown, hidden},
      };
    });
    await step(run, 'X5', 'an element on the hidden layer', async () => {
      const userData = `tbh:probe:${shortRandomId()}`;
      await insertProbeGeometry(page, layer.layerId, userData);
      const elements = await readPageElements(notePath, page, `Could not read page ${page + 1}.`);
      try {
        const probe = elements.find(element => element.userData === userData);
        return {
          ok: !!probe,
          detail: {
            returnedWhileHidden: !!probe,
            layerNum: probe?.layerNum ?? null,
            userDataKept: probe?.userData === userData,
            elementCount: elements.length,
          },
        };
      } finally {
        await recycleElements(elements);
      }
    });
  }

  await step(run, 'X6', 'custom layers until refused', async () => {
    const attempts: Array<{layerId: number; ok: boolean; error?: string}> = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      const layers = await getPageLayers(notePath, page);
      const layerId = freeCustomLayerId(layers) ?? 3;
      try {
        await insertPageLayer(notePath, page, {layerId, name: testLayerName(), isVisible: false, isCurrentLayer: false});
        attempts.push({layerId, ok: true});
      } catch (error) {
        attempts.push({layerId, ok: false, error: String(error)});
        break;
      }
    }
    const after = await getPageLayers(notePath, page);
    return {ok: true, detail: {attempts, customLayers: after.filter(item => item.layerId > 0).length, after}};
  });

  await step(run, 'X7', 'delete the test layers', async () => {
    const before = await getPageLayers(notePath, page);
    const ids = before.filter(isTestLayer).map(item => item.layerId);
    await deletePageLayers(notePath, page, ids);
    const after = await getPageLayers(notePath, page);
    return {ok: !after.some(isTestLayer), detail: {deleted: ids, after}};
  });
}

/** X8: a hidden layer on the current page: the user's current layer and element numbers must stay. */
async function currentPageExperiment(run: Run, notePath: string, page: number, keep: boolean): Promise<void> {
  await step(run, 'X8', 'hidden layer on the current page', async () => {
    const layersBefore = await getPageLayers(notePath, page);
    const layerId = freeCustomLayerId(layersBefore);
    if (layerId === null) {
      return {ok: false, detail: {reason: 'all three custom layers are in use', layers: layersForResult(layersBefore)}};
    }
    const numbersBefore = await elementNumbers(notePath, page);
    const name = testLayerName();
    const timings: Record<string, number> = {};
    let start = Date.now();
    await insertPageLayer(notePath, page, {layerId, name, isVisible: false, isCurrentLayer: false});
    timings.insert = Date.now() - start;
    start = Date.now();
    const layersAfter = await getPageLayers(notePath, page);
    timings.getLayers = Date.now() - start;
    const numbersAfter = await elementNumbers(notePath, page);
    const numbers = compareNumbers(numbersBefore.nums, numbersAfter.nums);
    let layersAtEnd: PageLayer[] = layersAfter;
    if (!keep) {
      start = Date.now();
      await deletePageLayers(notePath, page, [layerId]);
      timings.delete = Date.now() - start;
      layersAtEnd = await getPageLayers(notePath, page);
    }
    const added = layersAfter.find(item => item.name === name) ?? null;
    const currentKept = currentLayerId(layersAfter) === currentLayerId(layersBefore);
    return {
      ok: !!added && !added.isVisible && currentKept && numbers.same,
      detail: {
        page: page + 1,
        added,
        currentBefore: currentLayerId(layersBefore),
        currentAfter: currentLayerId(layersAfter),
        currentKept,
        elementCountBefore: numbersBefore.count,
        elementCountAfter: numbersAfter.count,
        numbers,
        kept: keep,
        layersBefore: layersForResult(layersBefore),
        layersAtEnd: layersForResult(layersAtEnd),
        timings,
      },
    };
  });
}

/** Deletes every test layer on every page of the open note; returns how many. */
export async function removeTestLayers(onProgress: (text: string) => void): Promise<number> {
  const {notePath, pageCount} = await readNoteInfo();
  let removed = 0;
  for (let page = 0; page < pageCount; page++) {
    onProgress(`Checking page ${page + 1} of ${pageCount}…`);
    const ids = (await getPageLayers(notePath, page)).filter(isTestLayer).map(layer => layer.layerId);
    if (ids.length > 0) {
      await deletePageLayers(notePath, page, ids);
      removed += ids.length;
    }
  }
  if (removed > 0) {
    await saveCurrentNoteForConsistency('removing the test layers');
  }
  return removed;
}
