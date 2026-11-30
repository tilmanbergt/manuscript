/**
 * Layers of a note page as the plugin sees them, and the names of the plugin's own layers
 * (technical-design-page-shift-fix.md §4). A page has the background (-1), the main layer (0) and
 * up to three custom layers (1–3).
 */

export type PageLayer = {
  layerId: number;
  name: string;
  isVisible: boolean;
  isCurrentLayer: boolean;
};

export const CUSTOM_LAYER_IDS = [1, 2, 3] as const;

/** Every layer the plugin names starts with this; the test layers of the experiments add "test-". */
export const MANUSCRIPT_LAYER_PREFIX = 'ManuscriptID-';
export const TEST_LAYER_PREFIX = `${MANUSCRIPT_LAYER_PREFIX}test-`;

/** The lowest custom layer id the page doesn't use, or null when all three are taken. */
export function freeCustomLayerId(layers: PageLayer[]): number | null {
  const used = new Set(layers.map(layer => layer.layerId));
  return CUSTOM_LAYER_IDS.find(id => !used.has(id)) ?? null;
}

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Six characters of base 36; `random` returns [0, 1). */
export function shortRandomId(random: () => number = Math.random): string {
  let id = '';
  for (let index = 0; index < 6; index++) {
    id += ID_CHARS[Math.min(ID_CHARS.length - 1, Math.floor(random() * ID_CHARS.length))];
  }
  return id;
}

export function testLayerName(random: () => number = Math.random): string {
  return `${TEST_LAYER_PREFIX}${shortRandomId(random)}`;
}

export function isTestLayer(layer: Pick<PageLayer, 'name'>): boolean {
  return layer.name.startsWith(TEST_LAYER_PREFIX);
}

/** The page's current layer, by id; null when the host marks none. */
export function currentLayerId(layers: PageLayer[]): number | null {
  return layers.find(layer => layer.isCurrentLayer)?.layerId ?? null;
}
