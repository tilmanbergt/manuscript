import {NOTE_SYSTEM_FONT_PATH} from '../../fontPaths';
import type {InsertionDraft} from '../../markerTypes';
import {penEditNumberText} from '../../penEditTags';
import {DEFAULT_FONT_SIZE, type Rect, type TextboxData} from '../../textboxModel';
import {locateHere, type HereTextbox} from './here';

/**
 * "Insert right here" as a new paragraph draft (technical-design-fine-marks.md §8): between the
 * paragraphs its handwriting starts at, like a caret in the gap, or a new textbox at the
 * handwriting's top left when no paragraph is near. Used by the page read (measured line heights)
 * and when the card opens with a reading that doesn't know the text yet
 * (technical-design-review-fresh-on-open.md §2: line heights from the font size). Pure.
 */

/** A textbox as the placing needs it: its place, its first line's height and its style. */
export type HereSource = HereTextbox & {textBox: TextboxData};

/** The first line's height when the textbox isn't measured. */
export function fallbackLineHeight(fontSize: number): number {
  return (fontSize || DEFAULT_FONT_SIZE) * 1.4;
}

/** A new textbox's style when no paragraph gives one. */
export const DEFAULT_NEW_BOX_STYLE: Omit<TextboxData, 'textRect'> = {
  fontSize: 36,
  fontPath: NOTE_SYSTEM_FONT_PATH,
  textContentFull: null,
  textAlign: 0,
  textBold: 0,
  textItalics: 0,
  textFrameWidthType: 0,
  textFrameStyle: 0,
  textEditable: 0,
};

export function hereInsertion(
  entry: {id: string; number: number | null},
  snippet: Rect,
  boxes: HereSource[],
  pageWidth: number,
): InsertionDraft | {reason: string} {
  const place = locateHere(snippet, boxes, pageWidth, entry.number);
  if (place.kind === 'unclear') {
    return {reason: place.reason};
  }
  const byUuid = (uuid: string | null) => (uuid ? boxes.find(box => box.uuid === uuid) ?? null : null);
  if (place.kind === 'gap') {
    const above = byUuid(place.above);
    const below = byUuid(place.below);
    const styleSource = above ?? below;
    if (!styleSource) {
      return {reason: `Text ${penEditNumberText(entry.number, true)}: no paragraph to put it next to.`};
    }
    const rect = styleSource.textBox.textRect;
    return {
      penEditId: entry.id,
      number: entry.number,
      left: rect.left,
      width: rect.right - rect.left,
      style: {...styleSource.textBox},
      aboveNumInPage: above?.numInPage ?? null,
      belowNumInPage: below?.numInPage ?? null,
      aboveRect: above ? {...above.textBox.textRect} : null,
      belowRect: below ? {...below.textBox.textRect} : null,
      here: 'gap',
    };
  }
  const styleSource = byUuid(place.styleFrom);
  const top = {left: place.left, top: place.top, right: place.left + place.width, bottom: place.top};
  return {
    penEditId: entry.id,
    number: entry.number,
    left: place.left,
    width: place.width,
    style: styleSource ? {...styleSource.textBox} : {...DEFAULT_NEW_BOX_STYLE, textRect: top},
    aboveNumInPage: null,
    belowNumInPage: null,
    aboveRect: null,
    belowRect: top,
    here: 'newBox',
  };
}
