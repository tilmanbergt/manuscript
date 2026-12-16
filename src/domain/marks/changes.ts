import type {Change, ChangeKind, EditMarkerOperationKind} from '../markerTypes';
import type {CaretInsertMode} from './place/point';
import {trailingDash} from '../paragraphJoin';
import {breakCommaTie} from '../punctText';
import type {PageMark, StrokeRef} from './pass2';
import {punctuationAtGap} from './place/closeUp';

/**
 * The review's changes from pass 2 (technical-design-consolidation-package-3.md §4.1): one
 * `Change` per placed mark - its kind, its textbox, its range in the textbox's text, its strokes,
 * the pen edit that gives its text, and the kind's own data. What a change reads as is worked out
 * later (`kinds/`, `assemble.ts`); what wasn't placed goes to To decide (`toDecide.ts`). Pure.
 */

const nums = (strokes: StrokeRef[]) => strokes.map(stroke => stroke.numInPage);

type Head = Pick<Change, 'id' | 'kind' | 'uuid' | 'numInPage' | 'lineIndex' | 'strokes'>;

const head = (id: string, kind: ChangeKind, view: {uuid: string; numInPage: number}, lineIndex: number, strokes: number[]): Head => ({
  id,
  kind,
  uuid: view.uuid,
  numInPage: view.numInPage,
  lineIndex,
  strokes,
});

/** The change of one placed mark. */
export function changeOf(mark: PageMark): Change {
  switch (mark.kind) {
    case 'line': {
      const kind: EditMarkerOperationKind = mark.owner ? 'replace' : 'delete';
      return {
        ...head(`${mark.strike.id}:${mark.view.uuid}`, kind, mark.view, mark.lineIndex, mark.consumed),
        range: {kind, start: mark.span.start, end: mark.span.end},
        ...(mark.owner ? {owner: {penEditId: mark.owner.id, number: mark.owner.number}} : {}),
      };
    }
    case 'split':
      return {
        ...head(`split:${mark.strokes[0].id}`, 'split', mark.view, 0, nums(mark.strokes)),
        range: {kind: 'replace', start: mark.offset, end: mark.offset},
      };
    case 'punct': {
      // Read by the plugin only: a circle it can't read waits for the user's pick in the review.
      const reading = mark.reading.punct ?? {char: null, tie: false};
      const char = reading.tie ? breakCommaTie(mark.mode) : reading.char;
      return {
        ...head(`punct:${mark.strokes[0].id}`, 'punct', mark.view, 0, nums(mark.strokes)),
        range: {kind: 'replace', start: mark.offset, end: mark.offset},
        punct: {offset: mark.offset, mode: mark.mode, char, source: char ? 'own' : 'none', tie: reading.tie},
        ...(mark.uncertain ? {uncertain: mark.uncertain} : {}),
      };
    }
    case 'space':
      return {
        ...head(`space:${mark.strokes[0].id}`, 'space', mark.view, 0, nums(mark.strokes)),
        range: {kind: 'replace', start: mark.offset, end: mark.offset, replacementText: ' '},
        ...(mark.uncertain ? {uncertain: mark.uncertain} : {}),
      };
    case 'swap': {
      const text = mark.view.text;
      const {a0, a1, b0, b1} = mark.zones;
      return {
        ...head(`swap:${mark.strokes[0].id}`, 'swap', mark.view, mark.lineIndex, nums(mark.strokes)),
        range: {kind: 'replace', start: a0, end: b1, replacementText: `${text.slice(b0, b1)}${text.slice(a1, b0)}${text.slice(a0, a1)}`},
        swap: {zones: mark.zones, fixCase: true, capsAvailable: false},
        ...(mark.uncertain ? {uncertain: mark.uncertain} : {}),
      };
    }
    case 'closeUp':
      return {
        ...head(`closeUp:${mark.strokes[0].id}`, 'closeUp', mark.view, 0, nums(mark.strokes)),
        range: {kind: 'replace', start: mark.start, end: mark.end, replacementText: '', joins: true},
        closeUp: {
          gapStart: mark.start,
          gapEnd: mark.end,
          punct: punctuationAtGap(mark.view.text, mark.start, mark.end),
          removePunct: false,
          ...(mark.wrap ? {wrap: true} : {}),
        },
      };
    case 'join': {
      const upperText = mark.upper.text;
      return {
        ...head(`join:${mark.strokes[0].id}`, 'join', mark.upper, mark.lineIndex, nums(mark.strokes)),
        range: {kind: 'replace', start: upperText.length, end: upperText.length},
        join: {belowUuid: mark.lower.uuid, belowNumInPage: mark.lower.numInPage, hyphen: trailingDash(upperText), removeHyphen: false},
      };
    }
    case 'slash': {
      const kind: EditMarkerOperationKind = mark.owner ? 'replace' : 'delete';
      return {
        ...head(`${mark.strokes[0].id}:${mark.view.uuid}`, kind, mark.view, mark.lineIndex, nums(mark.strokes)),
        range: {kind, start: mark.offset, end: mark.offset + 1},
        letter: true,
        ...(mark.uncertain ? {uncertain: mark.uncertain} : {}),
        ...(mark.owner ? {owner: {penEditId: mark.owner.id, number: mark.owner.number}} : {}),
      };
    }
  }
}

/** An insertion placed at its caret inside a textbox. */
export type InlineInsertion = {
  penEditId: string;
  number: number | null;
  textbox: {uuid: string; numInPage: number};
  offset: number;
  mode: CaretInsertMode;
  uncertain?: string;
};

/** The change of a pen edit's text placed at its caret inside a textbox. */
export function changeOfInsertion({penEditId, number, textbox, offset, mode, uncertain}: InlineInsertion): Change {
  return {
    ...head(`insert:${penEditId}`, 'insert', textbox, 0, []),
    range: {kind: 'replace', start: offset, end: offset},
    owner: {penEditId, number},
    insertMode: mode,
    ...(uncertain ? {uncertain} : {}),
  };
}

/** The textboxes a mark changes (a join changes two). */
export function textboxesOf(mark: PageMark): string[] {
  return mark.kind === 'join' ? [mark.upper.uuid, mark.lower.uuid] : [mark.view.uuid];
}
