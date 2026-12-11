import {fallbackLineHeight, hereInsertion, type HereSource} from './marks/place/hereInsertion';
import type {EditMarkerPreview, PageTextbox, PenTextState} from './markerTypes';
import type {PenEditEntry} from './penEditModel';
import type {Rect, TextboxData} from './textboxModel';
import {unionRects} from './geometry';

/**
 * New paragraphs shown at once when the card opens (technical-design-review-fresh-on-open.md §2):
 * a page's remembered reading doesn't know the "here" insertions tagged since (brackets with `+`
 * at the pen-up, "Insert right here"). They are placed from where the index entry's strokes were tagged and the
 * reading's own textboxes, with no page read; the page's background check replaces the result
 * with a full reading. Pure.
 */

/** What a textbox of the page view gives as a style: its font; the rest as a new textbox has it. */
function styleOf(textbox: PageTextbox): TextboxData {
  return {
    fontSize: textbox.fontSize,
    fontPath: textbox.fontPath,
    textContentFull: null,
    textRect: {...textbox.rect},
    textAlign: 0,
    textBold: textbox.bold ? 1 : 0,
    textItalics: 0,
    textFrameWidthType: 0,
    textFrameStyle: 0,
    textEditable: 0,
  };
}

/** Where the handwriting was tagged: its strokes' bounds, like the page read takes them; else the tag's rect. */
function snippetOf(entry: PenEditEntry): Rect {
  return unionRects(entry.strokeRects) ?? entry.rect;
}

/** A "here" insertion of this page the reading doesn't know yet. */
export function isNewHereEntry(entry: PenEditEntry, notePath: string, page: number, known: Record<string, unknown>): boolean {
  return (
    entry.state === 'active' &&
    entry.kind === 'insertion' &&
    entry.placement === 'here' &&
    entry.notePath === notePath &&
    entry.page === page &&
    !(entry.id in known)
  );
}

/**
 * The reading with the page's new "here" insertions added, and their ids. One that can't be placed
 * (over or beside a paragraph's text) is left to the check, which lists it under To decide.
 */
export function withHereInsertions(
  preview: EditMarkerPreview,
  entries: PenEditEntry[],
  states: Record<string, PenTextState>,
  pageWidth: number,
): {preview: EditMarkerPreview; added: string[]} {
  const base = preview.base;
  if (!base || !preview.pageText) {
    return {preview, added: []};
  }
  const fresh = entries.filter(entry => isNewHereEntry(entry, base.notePath, base.page, base.penStates));
  if (fresh.length === 0) {
    return {preview, added: []};
  }
  const boxes: HereSource[] = preview.pageText.textboxes.map(textbox => ({
    uuid: textbox.uuid,
    numInPage: textbox.numInPage,
    rect: {...textbox.rect},
    lineHeight: fallbackLineHeight(textbox.fontSize),
    textBox: styleOf(textbox),
  }));
  const insertions = [...base.insertions];
  const penEdits = [...base.penEdits];
  const penStates = {...base.penStates};
  const added: string[] = [];
  for (const entry of fresh) {
    const placed = hereInsertion(entry, snippetOf(entry), boxes, pageWidth);
    const state = states[entry.id];
    if ('reason' in placed || !state) {
      continue;
    }
    insertions.push({...placed, provisional: true});
    penEdits.push({id: entry.id, kind: entry.kind, number: entry.number, pictureUri: null});
    penStates[entry.id] = state;
    added.push(entry.id);
  }
  if (added.length === 0) {
    return {preview, added};
  }
  return {preview: {...preview, base: {...base, insertions, penEdits, penStates}}, added};
}
