import {ElementDataAccessor, ElementPointDataType, PluginCommAPI} from 'sn-plugin-lib';
import type {XY} from '../domain/penCoordinates';
import type {SdkResponse} from './sdkResult';

const errorText = (caught: unknown) => (caught instanceof Error ? caught.message : String(caught));

/**
 * Reads behind the pen-up record (technical-design-pen-up-record.md §3.2): a stroke's points and
 * pressures by its pen-up uuid, and the open note's path.
 */

/** A stroke's points and pressures read at its pen-up (technical-design-ink-timing-probe.md §12), or why not. */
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

/** The open note's path (`getCurrentFilePath`), or null. */
export async function readCurrentNotePath(): Promise<string | null> {
  try {
    const response = (await PluginCommAPI.getCurrentFilePath()) as SdkResponse<string>;
    return response?.success && typeof response.result === 'string' ? response.result : null;
  } catch {
    return null;
  }
}

