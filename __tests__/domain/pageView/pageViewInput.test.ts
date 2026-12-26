import {assembleMarkerPreview} from '../../../src/domain/marks/assemble';
import {DEFAULT_TEXTBOX_IMPORT_SETTINGS} from '../../../src/domain/importSettings';
import type {MarkerPreviewBase, PageTextbox} from '../../../src/domain/markerTypes';
import {pageViewInputOf} from '../../../src/domain/pageView/pageViewInput';
import {buildPageView, viewText} from '../../../src/domain/pageView/pageViewModel';

const TEXT = 'This can feel humble, but not because';

const textbox = {
  uuid: 'tb',
  numInPage: 2,
  layerNum: 0,
  originalText: TEXT,
  textRect: {left: 144, top: 155, right: 1248, bottom: 372},
  fontSize: 36,
  fontPath: null,
  textAlign: 0,
  textBold: 0,
  textItalics: 0,
  textFrameWidthType: 0,
  textFrameStyle: 0,
  textEditable: 0,
};

const textboxes: PageTextbox[] = [
  {uuid: 'tb', numInPage: 2, text: TEXT, rect: textbox.textRect, fontSize: 36, fontPath: null, bold: false, heading: false, region: 'text'},
  {uuid: 'next', numInPage: 17, text: 'Next.', rect: {left: 144, top: 400, right: 1248, bottom: 500}, fontSize: 36, fontPath: null, bold: false, heading: false, region: 'text'},
];

const pageText = {textboxes};

const base: MarkerPreviewBase = {
  notePath: '/n.note',
  page: 3,
  changes: [
    {
      id: 'r',
      kind: 'replace',
      uuid: 'tb',
      numInPage: 2,
      lineIndex: 0,
      range: {kind: 'replace', start: 14, end: 21},
      strokes: [4],
      owner: {penEditId: 'pe1', number: 1},
    },
  ],
  toDecide: [],
  markPoints: {},
  textboxes: [textbox],
  insertions: [
    {
      penEditId: 'pe2',
      number: 2,
      left: 144,
      width: 1104,
      styles: DEFAULT_TEXTBOX_IMPORT_SETTINGS.structure,
      aboveNumInPage: 2,
      belowNumInPage: 17,
      aboveRect: textbox.textRect,
      belowRect: {left: 144, top: 400, right: 1248, bottom: 500},
    },
  ],
  penEdits: [
    {id: 'pe1', kind: 'replacement', number: 1, pictureUri: null},
    {id: 'pe2', kind: 'insertion', number: 2, pictureUri: null},
  ],
  penStates: {},
};

const done = (text: string) => ({status: 'done' as const, text, correctedText: null, edges: null});

describe('pageViewInputOf', () => {
  it('is null without page text', () => {
    expect(pageViewInputOf(assembleMarkerPreview(base, {}))).toBeNull();
  });

  it('draws the assembled preview: the replacement bold, the new paragraph after its neighbour', () => {
    const preview = {...assembleMarkerPreview(base, {pe1: done('proud,'), pe2: done('A new one.')}), pageText};
    const view = buildPageView(pageViewInputOf(preview)!);
    expect(view.map(paragraph => paragraph.id)).toEqual(['tb', 'insert:pe2', 'next']);
    expect(viewText(view[0])).toBe('This can feel proud, but not because');
    expect(view[0].segments.find(segment => segment.style === 'inserted')).toMatchObject({text: 'proud,', op: 'r'});
    expect(view[1].segments).toEqual([{text: 'A new one.', style: 'inserted', op: 'insert:pe2'}]);
    expect(view[1].rect.left).toBe(144);
  });

  it('marks pen edits still being recognized with the placeholder', () => {
    const preview = {...assembleMarkerPreview(base, {pe1: done('proud,')}), pageText};
    const input = pageViewInputOf(preview)!;
    expect(input.pendingReading).toEqual({'insert:pe2': true});
    expect(viewText(buildPageView(input)[1])).toBe('✎ being read');
  });
});
