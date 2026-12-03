import {
  fontExperimentsFileName,
  installResultText,
  lineHeight,
  probeKind,
  summarizeFontFacts,
  type InstallTestResult,
} from '../../src/domain/fontExperiments';

describe('probeKind', () => {
  it('tells loading the file itself from a fallback copy and the default typeface', () => {
    expect(probeKind('loaded')).toBe('loaded');
    expect(probeKind('loaded from /storage/emulated/0/MyStyle/Manuscript/fonts/a.ttf (/x/a.ttf: missing)')).toBe('fallback');
    expect(probeKind('default: /storage/emulated/0/.data/fonts/a.ttf: RuntimeException: Font not found')).toBe('default');
    expect(probeKind(undefined)).toBe('none');
    expect(probeKind(null)).toBe('none');
  });
});

describe('lineHeight', () => {
  it('divides the layout by its lines, rounded to 0.1', () => {
    expect(lineHeight(200, 4)).toBe(50);
    expect(lineHeight(201, 4)).toBe(50.3);
  });
  it('is null without lines or height', () => {
    expect(lineHeight(200, 0)).toBeNull();
    expect(lineHeight(0, 4)).toBeNull();
  });
});

describe('fontExperimentsFileName', () => {
  it('has no colons or dots from the time', () => {
    expect(fontExperimentsFileName('2026-12-03T08:15:00.123Z')).toBe('manuscript-font-experiments-2026-12-03T08-15-00-123Z.json');
  });
});

describe('summarizeFontFacts', () => {
  it('says what S0 asks', () => {
    expect(
      summarizeFontFacts({
        assetPathFound: true,
        assetLoads: true,
        deviceFolderListed: true,
        deviceFontCount: 12,
        deviceFontsLoadable: 0,
        andikaInstalled: false,
        andikaLineRatio: 1.31,
      }),
    ).toBe(
      'bundled Andika found and loads; .data/fonts listed: 12 fonts, 0 load directly; Andika not in MyStyle/fonts; Andika lines 1.31× the system font\'s',
    );
  });
  it('names what failed', () => {
    expect(
      summarizeFontFacts({
        assetPathFound: false,
        assetLoads: false,
        deviceFolderListed: false,
        deviceFontCount: 0,
        deviceFontsLoadable: 0,
        andikaInstalled: true,
        andikaLineRatio: null,
      }),
    ).toBe('bundled Andika not found as a file; .data/fonts not listed; Andika is in MyStyle/fonts');
  });
});

describe('installResultText', () => {
  const base: InstallTestResult = {outcome: 'copied', attempts: ['FileUtils.copyFile: true'], targetSize: 802572, source: '/x/raw/a.ttf', probe: null};
  const loaded = {path: '/p', status: 'loaded', kind: 'loaded' as const, lineHeight: 50, ms: 3};
  it('reports a copy that loads', () => {
    expect(installResultText({...base, probe: loaded})).toBe('Andika copied to MyStyle/fonts (FileUtils.copyFile: true). It loads.');
  });
  it('writes nothing over an existing file', () => {
    expect(installResultText({...base, outcome: 'same', attempts: [], probe: loaded})).toBe('Andika is already in MyStyle/fonts - nothing written. It loads.');
    expect(installResultText({...base, outcome: 'different', attempts: []})).toBe('A different Andika-Regular.ttf is already in MyStyle/fonts - left as it is.');
  });
  it('names the failed attempts', () => {
    expect(installResultText({...base, outcome: 'failed', attempts: ['FileUtils.copyFile: false', 'RNFS.copyFile: Error: EACCES']})).toBe(
      'Andika could not be copied: FileUtils.copyFile: false; RNFS.copyFile: Error: EACCES.',
    );
  });
});
