import {withHereInsertions} from '../../src/domain/hereFromIndex';
import {assembleMarkerPreview} from '../../src/domain/marks/assemble';
import {hereInsertion, fallbackLineHeight} from '../../src/domain/marks/place/hereInsertion';
import {createEmptyPreview} from '../../src/domain/markerText';
import type {EditMarkerPreview, MarkerPreviewBase, PageTextbox, PenTextState} from '../../src/domain/markerTypes';
import {WAITING_RECOGNITION, type PenEditEntry} from '../../src/domain/penEditModel';
import type {Rect} from '../../src/domain/textboxModel';

const NOTE = '/storage/emulated/0/Note/a.note';
const PAGE_WIDTH = 1404;

const box = (uuid: string, numInPage: number, top: number, bottom: number): PageTextbox => ({
  uuid,
  numInPage,
  text: 'Some text',
  rect: {left: 280, top, right: 1344, bottom},
  fontSize: 36,
  fontPath: 'DroidSansFallbackFull.ttf',
  bold: false,
  heading: false,
  region: 'text',
});

const TEXTBOXES = [box('t1', 1, 147, 243), box('t2', 2, 267, 315), box('t3', 3, 339, 387)];

function reading(known: Record<string, PenTextState> = {}): EditMarkerPreview {
  const base: MarkerPreviewBase = {
    notePath: NOTE,
    page: 0,
    changes: [],
    toDecide: [],
    markPoints: {},
    textboxes: [],
    insertions: [],
    penEdits: [],
    penStates: known,
  };
  return {...createEmptyPreview(), base, pageText: {textboxes: TEXTBOXES}};
}

const waiting: PenTextState = {status: 'waiting', text: '', correctedText: null, edges: null};

const entry = (id: string, strokes: Rect[], overrides: Partial<PenEditEntry> = {}): PenEditEntry => ({
  id,
  kind: 'insertion',
  placement: 'here',
  notePath: NOTE,
  page: 0,
  number: null,
  createdAt: '2026-12-11T15:11:28.509Z',
  rect: {left: 0, top: 0, right: 10, bottom: 10},
  strokeRects: strokes,
  iconRect: {left: 167, top: 834, right: 207, bottom: 874},
  strokesTagged: true,
  mark: null,
  hasPicture: false,
  recognition: WAITING_RECOGNITION,
  correctedText: null,
  state: 'active',
  awaitingMark: null,
  edges: null,
  ...overrides,
});

describe('new paragraphs from the index when the card opens', () => {
  it('puts handwriting below the last paragraph after it, shown as being read', () => {
    const atEnd = entry('pe-end', [{left: 300, top: 1380, right: 1300, bottom: 1810}]);
    const {preview, added} = withHereInsertions(reading(), [atEnd], {'pe-end': waiting}, PAGE_WIDTH);
    expect(added).toEqual(['pe-end']);
    expect(preview.base?.insertions[0]).toMatchObject({penEditId: 'pe-end', here: 'gap', aboveNumInPage: 3, belowNumInPage: null});
    expect(preview.base?.penEdits).toEqual([{id: 'pe-end', kind: 'insertion', number: null, pictureUri: null}]);
    const shown = assembleMarkerPreview(preview.base!, preview.base!.penStates);
    expect(shown.changes.map(change => [change.kind, change.penStatus])).toEqual([['newParagraph', 'recognizing']]);
  });

  it('never applies a paragraph placed from the index, even once its text is there', () => {
    const atEnd = entry('pe-end', [{left: 300, top: 1380, right: 1300, bottom: 1810}]);
    const {preview} = withHereInsertions(reading(), [atEnd], {'pe-end': waiting}, PAGE_WIDTH);
    const ready: PenTextState = {status: 'done', text: 'A new paragraph', correctedText: null, edges: null};
    const shown = assembleMarkerPreview(preview.base!, {'pe-end': ready});
    expect(shown.newParagraphs?.[0].segments).toEqual([{text: 'A new paragraph', style: 'inserted'}]);
    expect(shown.applyPlan?.insertions ?? []).toEqual([]);
  });

  it('puts handwriting between two paragraphs between them', () => {
    const between = entry('pe-mid', [{left: 300, top: 250, right: 900, bottom: 262}, {left: 320, top: 252, right: 700, bottom: 264}]);
    const {preview} = withHereInsertions(reading(), [between], {'pe-mid': waiting}, PAGE_WIDTH);
    expect(preview.base?.insertions[0]).toMatchObject({here: 'gap', aboveNumInPage: 1, belowNumInPage: 2});
  });

  it('places like the page read does when the line heights are not measured', () => {
    const strokes = [{left: 300, top: 1380, right: 1300, bottom: 1810}];
    const boxes = TEXTBOXES.map(textbox => ({
      uuid: textbox.uuid,
      numInPage: textbox.numInPage,
      rect: textbox.rect,
      lineHeight: fallbackLineHeight(textbox.fontSize),
      textBox: {fontSize: 36, fontPath: 'DroidSansFallbackFull.ttf', textContentFull: null, textRect: textbox.rect, textAlign: 0, textBold: 0, textItalics: 0, textFrameWidthType: 0, textFrameStyle: 0, textEditable: 0},
    }));
    const read = hereInsertion({id: 'pe-end', number: null}, strokes[0], boxes, PAGE_WIDTH);
    const {preview} = withHereInsertions(reading(), [entry('pe-end', strokes)], {'pe-end': waiting}, PAGE_WIDTH);
    expect(preview.base?.insertions[0]).toEqual({...read, provisional: true});
  });

  it('leaves out what the reading knows, other pages and notes, other kinds, and what it cannot place', () => {
    const strokes = [{left: 300, top: 1380, right: 1300, bottom: 1810}];
    const entries = [
      entry('pe-known', strokes),
      entry('pe-other-page', strokes, {page: 1}),
      entry('pe-other-note', strokes, {notePath: '/other.note'}),
      entry('pe-caret', strokes, {placement: undefined}),
      entry('pe-done', strokes, {state: 'applied'}),
      // Over a paragraph's text: the check lists it under To decide.
      entry('pe-over', [{left: 300, top: 170, right: 900, bottom: 230}]),
    ];
    const states = Object.fromEntries(entries.map(item => [item.id, waiting]));
    const {preview, added} = withHereInsertions(reading({'pe-known': waiting}), entries, states, PAGE_WIDTH);
    expect(added).toEqual([]);
    expect(preview.base?.insertions).toEqual([]);
  });

  it('keeps a reading without its page text as it is', () => {
    const bare = {...reading(), pageText: undefined};
    expect(withHereInsertions(bare, [entry('pe-end', [])], {'pe-end': waiting}, PAGE_WIDTH).added).toEqual([]);
  });
});
