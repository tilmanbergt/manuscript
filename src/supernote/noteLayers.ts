import {PluginFileAPI} from 'sn-plugin-lib';
import type {PageLayer} from '../domain/layerNames';
import {assertApiSuccess, withTimeout, type SdkResponse} from './sdkResult';

/**
 * A note page's layers through the SDK, for Write Diagnostic Data (technical-design-page-shift-fix.md
 * §3). Layers belong to one page: ids -1 background, 0 main, 1–3 custom.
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
  const result = assertApiSuccess(response as SdkResponse<unknown>, `Could not read the layers of page ${page + 1}.`);
  return (Array.isArray(result) ? result : []).map(toPageLayer).filter((layer): layer is PageLayer => layer !== null);
}
