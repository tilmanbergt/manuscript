import type {Element} from 'sn-plugin-lib';
import {drawnRectOf} from '../domain/penEditResolve';
import type {Rect} from '../domain/textboxModel';

/** The rect of an element of NOTE's (`drawnRectOf`). */
export function elementRect(element: Element): Rect | null {
  return drawnRectOf(element);
}
