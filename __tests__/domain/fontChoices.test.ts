import {
  ANDIKA_PATH,
  chosenFontWarning,
  fontCaption,
  fontChoices,
  fontDisplayName,
  installMessage,
  isFontFileName,
  isUsable,
  type FontChoice,
} from '../../src/domain/fontChoices';

const SYSTEM = '/system/fonts/DroidSansFallbackFull.ttf';
const USER = '/storage/emulated/0/MyStyle/fonts';
const DEVICE = '/storage/emulated/0/.data/fonts';

const list = (input: Partial<Parameters<typeof fontChoices>[0]> = {}) =>
  fontChoices({userFiles: [], copyFiles: [], noteFonts: [], chosen: SYSTEM, ...input});

describe('fontChoices', () => {
  it('lists Andika, the user\'s fonts A–Z, the system font, then built-in fonts', () => {
    const choices = list({
      userFiles: ['Lato-Regular.ttf', 'Amatic.otf', 'notes.txt'],
      copyFiles: ['851tegakizatsu.ttf'],
      noteFonts: [`${DEVICE}/Kyokasho.ttf`],
    });
    expect(choices.map(choice => [choice.name, choice.source])).toEqual([
      ['Andika', 'recommended'],
      ['Amatic', 'user'],
      ['Lato Regular', 'user'],
      ['System font', 'system'],
      ['851tegakizatsu', 'device'],
      ['Kyokasho', 'device'],
    ]);
    expect(choices.every(choice => choice.measurable === null)).toBe(true);
  });

  it('shows Andika once: not installed, or as the file in MyStyle/fonts', () => {
    expect(list()[0]).toMatchObject({path: ANDIKA_PATH, installed: false});
    const installed = list({userFiles: ['Andika-Regular.ttf']});
    expect(installed[0]).toMatchObject({path: ANDIKA_PATH, installed: true});
    expect(installed.filter(choice => choice.path === ANDIKA_PATH)).toHaveLength(1);
  });

  it('knows a built-in font from a copy, with its path in the NOTE app\'s folder', () => {
    const copy = list({copyFiles: ['851tegakizatsu.ttf']}).find(choice => choice.source === 'device');
    expect(copy).toMatchObject({path: `${DEVICE}/851tegakizatsu.ttf`, hasCopy: true, inNote: false});
  });

  it('knows a built-in font from the note, without a copy, and puts fonts with a copy first', () => {
    const choices = list({copyFiles: ['Zeta.ttf'], noteFonts: [`${DEVICE}/Alpha.ttf`, `${DEVICE}/Zeta.ttf`]});
    const device = choices.filter(choice => choice.source === 'device');
    expect(device.map(choice => [choice.name, choice.hasCopy, choice.inNote])).toEqual([
      ['Zeta', true, true],
      ['Alpha', false, true],
    ]);
  });

  it('doesn\'t list a note font twice and leaves out copies named like a user font', () => {
    const choices = list({
      userFiles: ['Andika-Regular.ttf', 'Lato.ttf'],
      copyFiles: ['Andika-Regular.ttf', 'Lato.ttf'],
      noteFonts: [ANDIKA_PATH, SYSTEM, `${USER}/Lato.ttf`],
    });
    expect(choices.map(choice => choice.name)).toEqual(['Andika', 'Lato', 'System font']);
    expect(choices[0].inNote).toBe(true);
  });

  it('lists a chosen or note font from elsewhere by its own path', () => {
    const choices = list({chosen: `${USER}/Gone.ttf`, noteFonts: ['/sdcard/odd/Other.ttf', '']});
    expect(choices.slice(-2).map(choice => [choice.path, choice.source])).toEqual([
      ['/sdcard/odd/Other.ttf', 'device'],
      [`${USER}/Gone.ttf`, 'user'],
    ]);
  });
});

describe('font names', () => {
  it('reads .ttf and .otf in any case', () => {
    expect(['a.ttf', 'b.OTF', 'c.TTF', 'd.txt', 'ttf'].map(isFontFileName)).toEqual([true, true, true, false, false]);
  });
  it('turns a file name into a display name', () => {
    expect(fontDisplayName('Lato-Regular.ttf')).toBe('Lato Regular');
    expect(fontDisplayName('Martian Mono.ttf')).toBe('Martian Mono');
    expect(fontDisplayName('Source_Sans--3.OTF')).toBe('Source Sans 3');
  });
});

describe('fontCaption and isUsable', () => {
  const font = (extra: Partial<FontChoice>): FontChoice => ({
    path: '/x.ttf',
    name: 'X',
    source: 'user',
    installed: true,
    hasCopy: false,
    inNote: false,
    measurable: true,
    ...extra,
  });

  it('says what a usable font is', () => {
    expect(fontCaption(font({source: 'recommended'}))).toBe('recommended · more room for marks');
    expect(fontCaption(font({}))).toBe('your font');
    expect(fontCaption(font({source: 'system'}))).toBe('NOTE’s standard font');
    expect(fontCaption(font({source: 'device', hasCopy: true}))).toBe('built in · measured from your copy');
  });

  it('says "checking…" until a font is checked', () => {
    expect(fontCaption(font({measurable: null}))).toBe('your font · checking…');
    expect(isUsable(font({measurable: null}))).toBe(false);
  });

  it('shows Andika before Install without a check', () => {
    const andika = font({source: 'recommended', installed: false, measurable: null});
    expect(fontCaption(andika)).toBe('recommended · more room for marks');
    expect(isUsable(andika)).toBe(false);
  });

  it('says why a font can\'t be used and what helps', () => {
    expect(fontCaption(font({source: 'device', inNote: true, measurable: false}))).toBe(
      "built in, used in this note · can't be used: the plugin can't read built-in fonts. Put a copy of its file in MyStyle/Manuscript/fonts to use it.",
    );
    expect(fontCaption(font({measurable: false}))).toBe("your font · can't be used: the plugin couldn't read this file.");
    expect(fontCaption(font({source: 'device', hasCopy: true, measurable: false}))).toBe(
      "built in · can't be used: the plugin couldn't read your copy.",
    );
    expect(isUsable(font({measurable: false}))).toBe(false);
    expect(isUsable(font({}))).toBe(true);
  });
});

describe('chosenFontWarning', () => {
  it('warns about a chosen font that can\'t be measured or isn\'t installed', () => {
    const choices = list({noteFonts: [`${DEVICE}/Kyokasho.ttf`]}).map(choice =>
      choice.source === 'device' ? {...choice, measurable: false} : choice,
    );
    expect(chosenFontWarning(choices, `${DEVICE}/Kyokasho.ttf`)).toBe(
      "Text uses Kyokasho, which can't be measured: marks on it would be ignored. Choose another font, or put a copy of its file in MyStyle/Manuscript/fonts.",
    );
    expect(chosenFontWarning(choices, ANDIKA_PATH)).toBe(
      "Text uses Andika, which isn't in MyStyle/fonts: install it, or choose another font.",
    );
    expect(chosenFontWarning(choices, SYSTEM)).toBeNull();
  });
});

describe('installMessage', () => {
  it('names each outcome', () => {
    expect(installMessage('copied')).toBe('Andika installed and chosen for text. Existing pages change with Clean up layout.');
    expect(installMessage('different')).toBe('A different Andika-Regular.ttf is already in MyStyle/fonts - left as it is.');
    expect(installMessage('failed')).toBe('Andika could not be installed. Nothing was changed.');
  });
});
