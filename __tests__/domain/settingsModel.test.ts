import {exportRulesProblem, noteNameOf} from '../../src/domain/exportRulesCheck';
import {
  DEFAULT_PLUGIN_SETTINGS,
  parseSettings,
  serializeSettings,
} from '../../src/domain/settingsModel';

describe('parseSettings', () => {
  it('onboarding: not seen by default and in older files, seen only when true', () => {
    expect(parseSettings(null).onboarding).toEqual({seen: false});
    expect(parseSettings('{"version":1}').onboarding).toEqual({seen: false});
    expect(parseSettings('{"onboarding":{"seen":"yes"}}').onboarding).toEqual({seen: false});
    expect(parseSettings('{"onboarding":{"seen":true}}').onboarding).toEqual({seen: true});
  });

  it('gives the defaults for no file or unreadable JSON', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_PLUGIN_SETTINGS);
    expect(parseSettings('{not json')).toEqual(DEFAULT_PLUGIN_SETTINGS);
    expect(parseSettings('[1, 2]')).toEqual(DEFAULT_PLUGIN_SETTINGS);
  });

  it('round-trips every setting', () => {
    const settings = {
      ...DEFAULT_PLUGIN_SETTINGS,
      import: {
        ...DEFAULT_PLUGIN_SETTINGS.import,
        filePath: '/storage/emulated/0/Document/day.txt',
        linkToFile: false,
        structure: {...DEFAULT_PLUGIN_SETTINGS.import.structure, paragraphSeparator: 'line' as const},
      },
      layout: {margins: {left: 80, top: 90, right: 300, bottom: 600}, breakBefore: [1 as const], blockGap: 24, headingGap: 40},
      export: {
        ...DEFAULT_PLUGIN_SETTINGS.export,
        scope: 'wholeNote' as const,
        includeComments: true,
        rules: {
          ...DEFAULT_PLUGIN_SETTINGS.export.rules,
          comment: {...DEFAULT_PLUGIN_SETTINGS.export.rules.comment, bold: 'yes' as const},
        },
      },
      markers: {calibration: {offsetX: -10, offsetY: 0, widthAdjustment: 24, subpixelText: true}},
      backup: {beforeChanges: true},
    };
    expect(parseSettings(serializeSettings(settings))).toEqual(settings);
  });

  it('raises an old default width adjustment once and keeps a value set by hand', () => {
    const read = (version: number | undefined, widthAdjustment: number) =>
      parseSettings(JSON.stringify({version, markers: {calibration: {widthAdjustment}}})).markers.calibration.widthAdjustment;
    expect(read(1, 30)).toBe(37);
    expect(read(undefined, 30)).toBe(37);
    expect(read(1, 35)).toBe(35);
    expect(read(2, 30)).toBe(30);
    expect(read(2, 38)).toBe(37);
    expect(read(3, 38)).toBe(38);
    expect(read(2, 36)).toBe(36);
    expect(parseSettings(null).markers.calibration.widthAdjustment).toBe(37);
  });

  it('measures with whole-pixel letter widths unless subpixel text is switched on', () => {
    const read = (calibration: unknown) =>
      parseSettings(JSON.stringify({version: 3, markers: {calibration}})).markers.calibration.subpixelText;
    expect(parseSettings(null).markers.calibration.subpixelText).toBe(false);
    expect(read({widthAdjustment: 37})).toBe(false);
    expect(read({subpixelText: 'yes'})).toBe(false);
    expect(read({subpixelText: true})).toBe(true);
  });

  it('reads the Outline\'s heading settings field by field', () => {
    const settings = parseSettings(
      JSON.stringify({outline: {defaultHeadingLevel: 2, titleLevels: [3, 1, 7], titleStyles: {1: 4, 2: 9}}}),
    );
    expect(settings.outline).toEqual({defaultHeadingLevel: 2, titleLevels: [1, 3], titleStyles: {1: 4, 2: 3, 3: 2}, cleanupTitles: true});
    expect(parseSettings(null).outline).toEqual({defaultHeadingLevel: 1, titleLevels: [1, 2], titleStyles: {1: 1, 2: 3, 3: 2}, cleanupTitles: true});
    expect(parseSettings(JSON.stringify({outline: {cleanupTitles: false}})).outline.cleanupTitles).toBe(false);
  });

  it('rules stored with a heading rule: paragraphs and comments reach as far as it did', () => {
    const old = {
      heading: {minFontSize: 41, maxFontSize: 120},
      paragraph: {minFontSize: 30, maxFontSize: 40},
      comment: {minFontSize: 30, maxFontSize: 40, italic: 'yes'},
    };
    const rules = parseSettings(JSON.stringify({export: {rules: old}})).export.rules;
    expect(rules).not.toHaveProperty('heading');
    expect([rules.paragraph.maxFontSize, rules.comment.maxFontSize, rules.meta.maxFontSize]).toEqual([120, 120, 29]);
  });

  it('replaces only the invalid fields', () => {
    const parsed = parseSettings(
      JSON.stringify({
        import: {filename: 'a.txt', marginTop: 'wide', insertMode: 'somewhere', structure: {layoutMode: 'continuous', detectMarkdownHeadings: false, paragraphSeparator: 'line'}, fontSize: 20},
        export: {scope: 'pageRange', rules: {meta: {minFontSize: 50, maxFontSize: 10, italic: 'maybe'}}},
        markers: {calibration: {offsetX: 15, widthAdjustment: 900}},
        future: {anything: true},
      }),
    );
    expect(parsed.import.filePath).toBe('/storage/emulated/0/INBOX/a.txt');
    expect(parsed.layout).toEqual(DEFAULT_PLUGIN_SETTINGS.layout);
    expect(parsed.import.insertMode).toBe('auto');
    // Settings of the removed Continuous text import are read without errors and left out.
    expect(parsed.import.structure.paragraphSeparator).toBe('line');
    expect(parsed.import.structure).not.toHaveProperty('layoutMode');
    expect(parsed.import).not.toHaveProperty('fontSize');
    expect(parsed.import.structure.heading1).toEqual(DEFAULT_PLUGIN_SETTINGS.import.structure.heading1);
    expect(parsed.export.scope).toBe('pageRange');
    expect(parsed.export.rules.meta.minFontSize).toBe(DEFAULT_PLUGIN_SETTINGS.export.rules.meta.minFontSize);
    expect(parsed.export.rules.meta.italic).toBe('any');
    expect(parsed.markers.calibration).toEqual({offsetX: 15, offsetY: 0, widthAdjustment: 37, subpixelText: false});
    expect(parsed).not.toHaveProperty('future');
  });

  it('reads the page layout field by field and ignores the import\'s old margins', () => {
    const parsed = parseSettings(
      JSON.stringify({
        import: {marginLeft: 5, marginBottom: 7},
        layout: {margins: {left: 60, bottom: 'deep'}, breakBefore: [2, 5]},
      }),
    );
    expect(parsed.layout).toEqual({margins: {left: 60, top: 100, right: 280, bottom: 625}, breakBefore: [2], blockGap: 18, headingGap: 48});
    expect(parsed.import).not.toHaveProperty('marginLeft');
  });

  it('reads the text font as a path, else the system font', () => {
    const font = (fontPath: unknown) => parseSettings(JSON.stringify({import: {structure: {fontPath}}})).import.structure.fontPath;
    expect(font('/storage/emulated/0/MyStyle/fonts/Andika-Regular.ttf')).toBe('/storage/emulated/0/MyStyle/fonts/Andika-Regular.ttf');
    expect(font('Andika-Regular.ttf')).toBe('/system/fonts/DroidSansFallbackFull.ttf');
    expect(font(7)).toBe('/system/fonts/DroidSansFallbackFull.ttf');
    expect(parseSettings('{}').import.structure.fontPath).toBe('/system/fonts/DroidSansFallbackFull.ttf');
  });

  it('linked files follow every change unless switched off', () => {
    expect(parseSettings(null).linkedFiles).toEqual({alsoUpdate: true});
    expect(parseSettings('{"version":3}').linkedFiles).toEqual({alsoUpdate: true});
    expect(parseSettings('{"linkedFiles":{"alsoUpdate":"no"}}').linkedFiles).toEqual({alsoUpdate: true});
    const off = parseSettings('{"linkedFiles":{"alsoUpdate":false}}');
    expect(off.linkedFiles).toEqual({alsoUpdate: false});
    expect(parseSettings(serializeSettings(off)).linkedFiles).toEqual({alsoUpdate: false});
  });

  it('writes backups before changes only when switched on', () => {
    expect(parseSettings(null).backup).toEqual({beforeChanges: false});
    expect(parseSettings('{"version":2}').backup).toEqual({beforeChanges: false});
    expect(parseSettings('{"backup":{"beforeChanges":"yes"}}').backup).toEqual({beforeChanges: false});
    expect(parseSettings('{"backup":"on"}').backup).toEqual({beforeChanges: false});
    expect(parseSettings('{"backup":{"beforeChanges":true}}').backup).toEqual({beforeChanges: true});
  });

  it("keeps the recognizer's raw text only when switched on", () => {
    expect(parseSettings('{}').diagnostics.keepRawRecognition).toBe(false);
    expect(parseSettings(JSON.stringify({diagnostics: {keepRawRecognition: 'yes'}})).diagnostics.keepRawRecognition).toBe(false);
    expect(parseSettings(JSON.stringify({diagnostics: {keepRawRecognition: true}})).diagnostics.keepRawRecognition).toBe(true);
  });

  it('logs tagging steps unless switched off', () => {
    expect(parseSettings('{}').diagnostics.logTagSteps).toBe(true);
    expect(parseSettings(JSON.stringify({diagnostics: {logTagSteps: false}})).diagnostics.logTagSteps).toBe(false);
    expect(parseSettings(JSON.stringify({diagnostics: {logTagSteps: 'no'}})).diagnostics.logTagSteps).toBe(true);
    expect(parseSettings('{}').diagnostics.tagStepsAtOnce).toBe(false);
    expect(parseSettings(JSON.stringify({diagnostics: {tagStepsAtOnce: true}})).diagnostics.tagStepsAtOnce).toBe(true);
    expect(parseSettings(JSON.stringify({diagnostics: {penTimeline: true, timing: {busyProbe: true}}})).diagnostics).toEqual({
      logTagSteps: true,
      tagStepsAtOnce: false,
      keepRawRecognition: false,
    });
    expect(parseSettings('{}').experimental).toEqual({penUpRecord: true, markFromRecord: true, backgroundRecognition: true, drawnNumbers: true, bracketText: true});
    expect(parseSettings(JSON.stringify({experimental: {penUpRecord: false, markFromRecord: 'no', insertFirst: false}})).experimental).toEqual({
      penUpRecord: false,
      markFromRecord: true,
      backgroundRecognition: true,
      drawnNumbers: true,
      bracketText: true,
    });
  });

  it('reads the heading gap within limits', () => {
    expect(parseSettings(JSON.stringify({layout: {headingGap: 60}})).layout.headingGap).toBe(60);
    expect(parseSettings(JSON.stringify({layout: {headingGap: -5}})).layout.headingGap).toBe(48);
  });

  it('forgets a file from the former MyStyle import folder', () => {
    expect(parseSettings(JSON.stringify({import: {sourceFolder: 'myStyle', filename: 'a.txt'}})).import.filePath).toBe('');
  });

  it('prefers the absolute path over an older INBOX-relative one', () => {
    const parsed = parseSettings(JSON.stringify({import: {filePath: '/a/b.txt', filename: 'c.txt'}}));
    expect(parsed.import.filePath).toBe('/a/b.txt');
    expect(parsed.import.linkToFile).toBe(true);
  });
});

describe('export rules check', () => {
  const rules = DEFAULT_PLUGIN_SETTINGS.export.rules;

  it('accepts the defaults and names a class with min above max', () => {
    expect(exportRulesProblem(rules)).toBeNull();
    expect(exportRulesProblem({...rules, comment: {...rules.comment, minFontSize: 250}})).toBe(
      'Comment: the min size is above the max size.',
    );
  });

  it('shows the note name without folder and extension', () => {
    expect(noteNameOf('/storage/emulated/0/Note/3 Resources/20261115_144717.note')).toBe('20261115_144717');
  });

  it('swaps y and z only when switched on', () => {
    expect(parseSettings(null).keyboard).toEqual({swapYAndZ: false});
    expect(parseSettings('{"keyboard":{"swapYAndZ":"yes"}}').keyboard).toEqual({swapYAndZ: false});
    const on = parseSettings('{"keyboard":{"swapYAndZ":true}}');
    expect(parseSettings(serializeSettings(on)).keyboard).toEqual({swapYAndZ: true});
  });
});
