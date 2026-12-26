import {textboxStyle} from '../../src/domain/textboxInsert';

describe('the style of a new textbox', () => {
  it("copies the other textbox's, with NOTE's defaults for what it doesn't set", () => {
    const style = {fontSize: 0, fontPath: '', textBold: 1} as never;
    expect(textboxStyle(style)).toEqual({
      fontSize: 32,
      fontPath: null,
      textAlign: 0,
      textBold: 1,
      textItalics: 0,
      textFrameWidthType: 0,
      textFrameStyle: 0,
      textEditable: 0,
    });
  });
});
