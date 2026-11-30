/**
 * Results of the temporary Layer experiments (technical-design-page-shift-fix.md §4): what each
 * step did, how long it took, and the comparisons the steps make. The experiments themselves are
 * `actions/layerExperiments.ts`. Removed with the button before the next release.
 */
import {MANUSCRIPT_LAYER_PREFIX, type PageLayer} from './layerNames';

export type ExperimentStep = {
  id: string;
  title: string;
  /** null: skipped, because an earlier step it needs failed. */
  ok: boolean | null;
  ms: number | null;
  detail?: Record<string, unknown>;
  error?: string;
};

export function summarizeSteps(steps: ExperimentStep[]): string {
  const run = steps.filter(step => step.ok !== null);
  const passed = run.filter(step => step.ok).length;
  const skipped = steps.length - run.length;
  return `${run.length} checks, ${passed} passed${skipped ? `, ${skipped} skipped` : ''}`;
}

/** Min, median and max of some timings, rounded to 0.1 ms; null when there are none. */
export function timingStats(values: number[]): {min: number; median: number; max: number; count: number} | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  const round = (value: number) => Math.round(value * 10) / 10;
  return {min: round(sorted[0]), median: round(median), max: round(sorted[sorted.length - 1]), count: sorted.length};
}

/** Whether a page's element numbers stayed the same across a layer change. */
export function compareNumbers(before: number[], after: number[]): {same: boolean; added: number[]; removed: number[]} {
  const was = new Set(before);
  const is = new Set(after);
  const added = [...is].filter(num => !was.has(num)).sort((a, b) => a - b);
  const removed = [...was].filter(num => !is.has(num)).sort((a, b) => a - b);
  return {same: added.length === 0 && removed.length === 0, added, removed};
}

/** Layers for the result file: the user's own names only as their length. */
export function layersForResult(layers: PageLayer[]): PageLayer[] {
  return layers.map(layer =>
    layer.layerId <= 0 || layer.name.startsWith(MANUSCRIPT_LAYER_PREFIX)
      ? layer
      : {...layer, name: `[${layer.name.length} characters]`},
  );
}

/** A name of exactly `length` characters that starts like the test layers (for the name check). */
export function longTestLayerName(base: string, length = 40): string {
  return (base + 'x'.repeat(length)).slice(0, length);
}

export function layerExperimentsFileName(createdAt: string): string {
  return `manuscript-layer-experiments-${createdAt.replace(/[:.]/g, '-')}.json`;
}
