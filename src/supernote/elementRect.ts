import type {Element} from 'sn-plugin-lib';
import {boundsOfPoints} from '../domain/geometry';
import {buildRecognizeRect} from '../domain/markerStrokes';
import type {Rect} from '../domain/textboxModel';

/** An element's rect: the host's recognize rect, or a straight line's or polygon's points. */
export function elementRect(element: Element): Rect | null {
  return buildRecognizeRect(element.recognizeResult) ?? boundsOfPoints(element.geometry?.points ?? []);
}
