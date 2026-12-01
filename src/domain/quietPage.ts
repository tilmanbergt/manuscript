import {isSupportedEditMarkerElement} from './markerStrokes';
import {parsePenEditUserData} from './penEditTags';
import {isNormalTextElement} from './textboxEditPlan';
import type {PageElementData} from './textboxModel';

/**
 * A quiet page has nothing for the Review (technical-design-review-speed.md §2.1): the full analysis
 * would list no change, nothing to decide and no note, so the Review shows it as done from its
 * elements alone, without the pen-edit context, the strokes or any measuring. Pure.
 *
 * Quiet when all of these hold:
 * 1. no active pen-edit entry of the note has this page (the page sync has nothing to mark lost);
 * 2. no element carries a pen-edit tag (no tagged text, comment, image, badge or number of ours;
 *    the sync's moving and reviving need a badge on the page);
 * 3. no textbox with text, or no stroke or line on the main layer: marks act only on textboxes
 *    (pass 2 places on textbox views; an unclear mark is listed only on or beside a textbox), and
 *    without strokes there are no marks.
 */
export function isQuietPage(elements: PageElementData[], activeEntriesOnPage: number): boolean {
  if (activeEntriesOnPage > 0) {
    return false;
  }
  let textboxes = false;
  let strokes = false;
  for (const element of elements) {
    if (parsePenEditUserData(element.userData) !== null) {
      return false;
    }
    textboxes = textboxes || isNormalTextElement(element);
    strokes = strokes || isSupportedEditMarkerElement(element);
    if (textboxes && strokes) {
      return false;
    }
  }
  return true;
}

/** What a quiet page had, for the marker log. */
export function quietSummary(elements: PageElementData[]): {elements: number; textboxes: number; strokes: number} {
  return {
    elements: elements.length,
    textboxes: elements.filter(element => isNormalTextElement(element)).length,
    strokes: elements.filter(isSupportedEditMarkerElement).length,
  };
}
