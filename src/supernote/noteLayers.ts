import {PluginFileAPI} from 'sn-plugin-lib';
import type {PageLayer} from '../domain/layerNames';
import {assertApiSuccess, assertBooleanSuccess, withTimeout} from './sdkResult';

/**
 * A note page's layers through the SDK (technical-design-page-shift-fix.md §3, §4). Layers belong
 * to one page: ids -1 background, 0 main, 1–3 custom. The SDK's checks refuse a layer id outside
 * 0–3 in `insertLayer` and `modifyLayers`, so the background is never passed back.
 */

const LAYER_TIMEOUT_MS = 10_000;

function toPageLayer(value: unknown): PageLayer | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const layer = value as Record<string, unknown>;
  if (typeof layer.layerId !== 'number') {
    return null;
  }
  return {
    layerId: layer.layerId,
    name: typeof layer.name === 'string' ? layer.name : '',
    isVisible: layer.isVisible === true,
    isCurrentLayer: layer.isCurrentLayer === true,
  };
}

export async function getPageLayers(notePath: string, page: number): Promise<PageLayer[]> {
  const response = await withTimeout(
    PluginFileAPI.getLayers(notePath, page),
    LAYER_TIMEOUT_MS,
    `Timeout reading the layers of page ${page + 1}`,
  );
  const result = assertApiSuccess(response as any, `Could not read the layers of page ${page + 1}.`);
  return (Array.isArray(result) ? result : []).map(toPageLayer).filter((layer): layer is PageLayer => layer !== null);
}

export async function insertPageLayer(notePath: string, page: number, layer: PageLayer): Promise<void> {
  const response = await withTimeout(
    PluginFileAPI.insertLayer(notePath, page, layer),
    LAYER_TIMEOUT_MS,
    `Timeout adding a layer to page ${page + 1}`,
  );
  assertBooleanSuccess(response as any, `Could not add a layer to page ${page + 1}.`);
}

/** Changes names and visibility; layers not passed stay as they are, the background is left out. */
export async function modifyPageLayers(notePath: string, page: number, layers: PageLayer[]): Promise<void> {
  const response = await withTimeout(
    PluginFileAPI.modifyLayers(notePath, page, layers.filter(layer => layer.layerId >= 0)),
    LAYER_TIMEOUT_MS,
    `Timeout changing the layers of page ${page + 1}`,
  );
  assertBooleanSuccess(response as any, `Could not change the layers of page ${page + 1}.`);
}

export async function deletePageLayers(notePath: string, page: number, layerIds: number[]): Promise<void> {
  const response = await withTimeout(
    PluginFileAPI.deleteLayers(notePath, page, layerIds),
    LAYER_TIMEOUT_MS,
    `Timeout removing layers of page ${page + 1}`,
  );
  assertBooleanSuccess(response as any, `Could not remove layers of page ${page + 1}.`);
}
