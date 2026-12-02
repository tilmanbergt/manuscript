/**
 * Layers of a note page as the plugin sees them (technical-design-page-shift-fix.md §3). A page has
 * the background (-1), the main layer (0) and up to three custom layers (1–3).
 */

export type PageLayer = {
  layerId: number;
  name: string;
  isVisible: boolean;
  isCurrentLayer: boolean;
};

/** Every layer the plugin would name starts with this; Write Diagnostic Data shows such names. */
export const MANUSCRIPT_LAYER_PREFIX = 'ManuscriptID-';
