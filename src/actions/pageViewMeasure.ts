/**
 * Measuring the page view's paragraphs (technical-design-page-review.md §3, §4.3): each paragraph's
 * text after Apply in NOTE's own text layout (the native detailed measurement, as the mark
 * placement uses it), at its width, font size and font file. Kept in a small cache, so turning back
 * to a page measures nothing. A paragraph the native module can't measure gets an estimated height
 * and no lines: it is drawn wrapped by the UI, without taps inside it.
 */
import type {ViewParagraph} from '../domain/pageView/pageViewModel';
import {viewText} from '../domain/pageView/pageViewModel';
import {
  countExplicitEmptyLines,
  estimateTextboxHeightFallback,
  getExtraLineStep,
  type NativeDetailedMeasurement,
  type TextboxMeasurementCalibration,
} from '../domain/textboxLayout';
import {readPageSize} from '../supernote/noteElements';
import {measureDetailedTextLayout} from '../supernote/textboxMetrics';
import {startTiming} from '../utils/perf';

export type MeasuredParagraph = {measurement: NativeDetailedMeasurement | null; height: number};

/** Measurements kept, most recent last. */
const CACHE_SIZE = 300;
const cache = new Map<string, MeasuredParagraph>();

function keyOf(text: string, width: number, fontSize: number, fontPath: string | null, calibration: TextboxMeasurementCalibration): string {
  return [text, width, fontSize, fontPath ?? '', calibration.widthAdjustment].join('|');
}

function remember(key: string, value: MeasuredParagraph): void {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > CACHE_SIZE) {
    const oldest = cache.keys().next().value as string;
    cache.delete(oldest);
  }
}

async function measureOne(paragraph: ViewParagraph, calibration: TextboxMeasurementCalibration): Promise<MeasuredParagraph> {
  const text = viewText(paragraph);
  const width = Math.max(1, paragraph.rect.right - paragraph.rect.left);
  const key = keyOf(text, width, paragraph.fontSize, paragraph.fontPath, calibration);
  const known = cache.get(key);
  if (known) {
    remember(key, known);
    return known;
  }
  const measurement = await measureDetailedTextLayout(text, width, paragraph.fontSize, paragraph.fontPath ?? undefined, calibration);
  const empty = countExplicitEmptyLines(text);
  const extra = empty > 0 ? empty * getExtraLineStep(paragraph.fontSize) : 0;
  const height = (measurement?.layoutHeight ?? estimateTextboxHeightFallback(text, width, paragraph.fontSize)) + extra;
  const value = {measurement: measurement && measurement.lines.length > 0 ? measurement : null, height};
  if (measurement) {
    remember(key, value);
  }
  return value;
}

/** Every paragraph of a page measured, one after another (the native module is ours, no host queue). */
export async function measurePageView(
  paragraphs: ViewParagraph[],
  calibration: TextboxMeasurementCalibration,
  page: number,
): Promise<Map<string, MeasuredParagraph>> {
  const before = cache.size;
  const end = startTiming('pageView.measure', {page, paragraphs: paragraphs.length});
  const measured = new Map<string, MeasuredParagraph>();
  let failed = 0;
  for (const paragraph of paragraphs) {
    const result = await measureOne(paragraph, calibration);
    if (!result.measurement) {
      failed += 1;
    }
    measured.set(paragraph.id, result);
  }
  end({newMeasurements: Math.max(0, cache.size - before), failed});
  return measured;
}

/** The size NOTE's pages have when the host doesn't say (A5 X, A6 X). */
const FALLBACK_PAGE_SIZE = {width: 1404, height: 1872};
const pageSizes = new Map<string, {width: number; height: number}>();

/** A note's page size, read once per note (a note's pages share one template size). */
export async function notePageSize(notePath: string, page: number): Promise<{width: number; height: number}> {
  const known = pageSizes.get(notePath);
  if (known) {
    return known;
  }
  try {
    const size = await readPageSize(notePath, page);
    if (size.width > 0 && size.height > 0) {
      const value = {width: size.width, height: size.height};
      pageSizes.set(notePath, value);
      return value;
    }
  } catch {
    // The fallback below.
  }
  return FALLBACK_PAGE_SIZE;
}
