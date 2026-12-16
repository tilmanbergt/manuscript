import {newTextboxStyle} from '../../importSettings';
import type {InsertionDraft, InsertionPlan, NewParagraphDraft, PenTextState, ReviewChange} from '../../markerTypes';
import {showSplits, splitChangeText} from '../../paragraphMarks';
import {caretInsertionText} from '../../penEditCaret';
import {edgeViewOf, penOperationStatus, penTextOf, penTextFor, placeholder, replaced, type KindContext, type Resolved} from './common';

/**
 * Tagged text put in: at its caret inside a paragraph (with the spaces it needs), or as a new
 * paragraph between two (`newParagraphOf`: a textbox of its own, in the style its text asks for).
 * Pure.
 */
export function resolveInsert(change: ReviewChange, context: KindContext): Resolved {
  const {original, start, end} = context;
  const {status, text} = penTextFor(change, context.penStates);
  const joined = text ? caretInsertionText(original, start, text, change.insertMode ?? 'betweenWords') : '';
  const shown = text || placeholder('insertion', change.owner?.number ?? null, status);
  const resolved: ReviewChange = {
    ...change,
    penStatus: status,
    replacementText: text || undefined,
    edgeView: edgeViewOf(original, start, end, true, joined ? showSplits(joined) : ` ${shown} `),
  };
  if (status === 'ready' && joined) {
    return {state: 'ready', change: resolved, shown: replaced(context, showSplits(joined)), applied: replaced(context, joined)};
  }
  const pending = change.insertMode === 'paragraph' ? showSplits(splitChangeText(shown)) : ` ${shown} `;
  return {state: 'waiting', change: resolved, shown: {...replaced(context, pending), pending: true}};
}

/** A new paragraph between two: its change, how the page view draws it, and its plan once ready. */
export function newParagraphOf(
  insertion: InsertionDraft,
  penStates: Record<string, PenTextState>,
): {change: ReviewChange; draft: NewParagraphDraft; plan: InsertionPlan | null} {
  const state = penStates[insertion.penEditId];
  const status = penOperationStatus(state);
  const text = status === 'ready' ? penTextOf(state) : '';
  const here = insertion.here !== undefined;
  const shown = text || placeholder('insertion', insertion.number, status, here);
  const id = `insert:${insertion.penEditId}`;
  const change: ReviewChange = {
    id,
    kind: 'newParagraph',
    uuid: `new:${insertion.penEditId}`,
    numInPage: insertion.aboveNumInPage ?? 0,
    lineIndex: 0,
    range: {kind: 'replace', start: 0, end: 0},
    strokes: [],
    owner: {penEditId: insertion.penEditId, number: insertion.number, ...(here ? {here: true} : {})},
    textStart: 0,
    penStatus: status,
    replacementText: text || undefined,
  };
  // Its own look, by its text (`#`s at its start make it a heading), whatever is next to it.
  const style = newTextboxStyle(insertion.styles, text);
  const draft: NewParagraphDraft = {
    opId: id,
    segments: [{text: shown, style: text ? 'inserted' : 'muted'}],
    aboveNumInPage: insertion.aboveNumInPage,
    belowNumInPage: insertion.belowNumInPage,
    left: insertion.left,
    width: insertion.width,
    fontSize: style.fontSize,
    fontPath: style.fontPath,
    bold: style.textBold !== 0,
    ...(insertion.here === 'newBox' && insertion.belowRect ? {top: insertion.belowRect.top} : {}),
  };
  const plan: InsertionPlan | null =
    status === 'ready' && !insertion.provisional
      ? {
          penEditId: insertion.penEditId,
          text,
          left: insertion.left,
          width: insertion.width,
          style,
          aboveRect: insertion.aboveRect,
          belowRect: insertion.belowRect,
        }
      : null;
  return {change, draft, plan};
}
