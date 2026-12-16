import {DEFAULT_TEXTBOX_IMPORT_SETTINGS, newTextboxStyle} from '../../src/domain/importSettings';
import {assembleMarkerPreview} from '../../src/domain/marks/assemble';
import type {MarkerPreviewBase, PenTextState} from '../../src/domain/markerTypes';

const STYLES = {...DEFAULT_TEXTBOX_IMPORT_SETTINGS.structure, fontPath: '/fonts/Andika.ttf'};

describe('the style of a textbox the plugin inserts', () => {
  it('is the paragraph style for plain text', () => {
    expect(newTextboxStyle(STYLES, 'A new thought.')).toEqual({
      fontSize: 36,
      fontPath: '/fonts/Andika.ttf',
      textAlign: 0,
      textBold: 0,
      textItalics: 0,
      textFrameWidthType: 0,
      textFrameStyle: 0,
      textEditable: 0,
    });
  });

  it("is the heading level's style when the text starts with its #s", () => {
    expect(newTextboxStyle(STYLES, '# Part one')).toMatchObject({fontSize: 52, textBold: 1});
    expect(newTextboxStyle(STYLES, '## Methods')).toMatchObject({fontSize: 46, textBold: 1});
    expect(newTextboxStyle(STYLES, '#### Deep')).toMatchObject({fontSize: 40, textBold: 1});
    expect(newTextboxStyle(STYLES, '#tag is no heading')).toMatchObject({fontSize: 36, textBold: 0});
  });

  it('falls back to the system font when Settings has none', () => {
    expect(newTextboxStyle({...STYLES, fontPath: ''}, 'Text').fontPath).toBeTruthy();
  });
});

describe('a new paragraph right below a heading', () => {
  const heading = {
    uuid: 'h',
    numInPage: 1,
    layerNum: 0,
    originalText: 'Chapter one',
    textRect: {left: 144, top: 100, right: 1248, bottom: 180},
    fontSize: 52,
    fontPath: null,
    textAlign: 0,
    textBold: 1,
    textItalics: 0,
    textFrameWidthType: 0,
    textFrameStyle: 0,
    textEditable: 0,
  };
  const base: MarkerPreviewBase = {
    notePath: '/n.note',
    page: 0,
    changes: [],
    toDecide: [],
    markPoints: {},
    textboxes: [heading],
    insertions: [
      {
        penEditId: 'pe',
        number: 1,
        left: 144,
        width: 1104,
        styles: STYLES,
        aboveNumInPage: 1,
        belowNumInPage: null,
        aboveRect: heading.textRect,
        belowRect: null,
      },
    ],
    penEdits: [{id: 'pe', kind: 'insertion', number: 1, pictureUri: null}],
    penStates: {},
  };
  const ready = (text: string): Record<string, PenTextState> => ({pe: {status: 'done', text, correctedText: null, edges: null}});

  it("gets the paragraph style, not the heading's, in the preview and when applied", () => {
    const preview = assembleMarkerPreview(base, ready('The first paragraph.'));
    expect(preview.newParagraphs?.[0]).toMatchObject({fontSize: 36, bold: false, fontPath: '/fonts/Andika.ttf'});
    expect(preview.applyPlan?.insertions[0].style).toMatchObject({fontSize: 36, textBold: 0, fontPath: '/fonts/Andika.ttf'});
  });

  it('becomes a heading only by its own #s', () => {
    const preview = assembleMarkerPreview(base, ready('## Section'));
    expect(preview.newParagraphs?.[0]).toMatchObject({fontSize: 46, bold: true});
    expect(preview.applyPlan?.insertions[0].style).toMatchObject({fontSize: 46, textBold: 1});
  });
});
