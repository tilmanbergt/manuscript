/**
 * A note in memory (technical-design-note-model.md §5): the elements of each page as plain values,
 * shaped like the page elements the pure logic already works with (`PageElementData`), so every rule
 * runs on the model as on a page just read. No SDK objects and no stroke points. Pure.
 */
import {boundsOfPoints} from '../geometry';
import {buildRecognizeRect} from '../markerStrokes';
import type {FrameData, PageElementData, Rect, TextboxData} from '../textboxModel';

export type NoteElement = Omit<PageElementData, 'title' | 'link'> & {
  userData: string | null;
  title: (FrameData & {style: number}) | null;
  link: (FrameData & {destPage: number; showText: string}) | null;
  /** Where the recognizer or a drawing's points say it is: strokes and drawings (see `statedRect` for the others). */
  drawnRect: Rect | null;
};

/** A page's elements in the page's order. */
export type NotePage = NoteElement[];

/** What `noteElement` reads of an SDK element. */
export type ReadElement = Omit<PageElementData, 'title' | 'link'> & {
  title: (FrameData & {style?: number}) | null;
  link: (FrameData & {destPage?: number; showText?: string | null}) | null;
  recognizeResult?: unknown;
};

const frame = ({X, Y, width, height}: FrameData): FrameData => ({X, Y, width, height});

/** An element as the model keeps it. The uuid is left out: it changes with every read. */
export function noteElement(read: ReadElement): NoteElement {
  const {textBox, title, link, picture, geometry} = read;
  return {
    uuid: '',
    type: read.type,
    layerNum: read.layerNum,
    numInPage: read.numInPage,
    userData: typeof read.userData === 'string' ? read.userData : null,
    textBox: textBox ? {...plainTextbox(textBox), textRect: {...textBox.textRect}} : null,
    title: title ? {...frame(title), style: title.style ?? 0} : null,
    link: link ? {...frame(link), destPage: link.destPage ?? -1, showText: link.showText ?? ''} : null,
    picture: picture?.rect ? {rect: {...picture.rect}} : null,
    geometry: geometry ? {type: geometry.type, points: (geometry.points ?? []).map(({x, y}) => ({x, y}))} : null,
    drawnRect: buildRecognizeRect(read.recognizeResult) ?? boundsOfPoints(geometry?.points ?? []),
  };
}

function plainTextbox(box: TextboxData): TextboxData {
  return {
    fontSize: box.fontSize,
    fontPath: box.fontPath,
    textContentFull: box.textContentFull,
    textRect: box.textRect,
    textAlign: box.textAlign,
    textBold: box.textBold,
    textItalics: box.textItalics,
    textFrameWidthType: box.textFrameWidthType,
    textFrameStyle: box.textFrameStyle,
    textEditable: box.textEditable,
  };
}

/** Everything of an element except its number: what stays the same when a page is only renumbered. */
function content({numInPage: _num, ...rest}: NoteElement): string {
  return JSON.stringify(rest);
}

/** Whether two readings of a page are the same in everything. */
export const samePage = (one: NotePage, other: NotePage): boolean => JSON.stringify(one) === JSON.stringify(other);

/**
 * The element on a page read again: the same one under its old number, else the one that is the same
 * in everything but its number (inserting and deleting renumber a page). Undefined when it changed or
 * is gone. Several that are the same in everything are interchangeable: the first not `taken`.
 */
export function findAgain(page: NotePage, element: NoteElement, taken: ReadonlySet<number> = new Set()): NoteElement | undefined {
  const wanted = content(element);
  const same = page.filter(item => !taken.has(item.numInPage) && item.type === element.type && content(item) === wanted);
  return same.find(item => item.numInPage === element.numInPage) ?? same[0];
}
