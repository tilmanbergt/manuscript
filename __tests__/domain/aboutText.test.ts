import {
  buildLine,
  buildVersionText,
  changelogSegments,
  commitLine,
  deviceLine,
  releaseHeader,
  releaseTabLabel,
  type AboutBuild,
} from '../../src/domain/aboutText';
import {segmentsText} from '../../src/domain/textPages';

const BUILD: AboutBuild = {
  version: '0.3.0',
  label: '0.5.0-alpha+a1b2c3d',
  nextVersion: '0.5.0',
  stage: 'alpha',
  release: false,
  versionCode: 473462,
  builtAt: '2026-12-12T12:30:00Z',
  commit: 'a1b2c3d',
  dirty: false,
};

describe('buildVersionText', () => {
  it('names the release, the next version with its stage, or the build label', () => {
    expect(buildVersionText({...BUILD, release: true, version: '0.5.0'})).toBe('0.5.0');
    expect(buildVersionText(BUILD)).toBe('0.5.0 alpha');
    expect(buildVersionText({...BUILD, nextVersion: null, stage: null, label: '0.3.0+dev.a1b2c3d'})).toBe('0.3.0+dev.a1b2c3d');
  });
});

describe('build and commit lines', () => {
  it('shows the build number and date, "dev" without a number', () => {
    expect(buildLine(BUILD)).toBe('build 473462 · 2026-12-12');
    expect(buildLine({...BUILD, versionCode: 0})).toBe('build dev · 2026-12-12');
  });

  it('notes a development build and uncommitted changes', () => {
    expect(commitLine({...BUILD, release: true})).toBe('commit a1b2c3d');
    expect(commitLine(BUILD)).toBe('commit a1b2c3d · development build');
    expect(commitLine({...BUILD, dirty: true})).toBe('commit a1b2c3d · development build, uncommitted changes');
  });
});

describe('deviceLine', () => {
  it('joins maker, model and Android version, without the fingerprint', () => {
    expect(deviceLine({manufacturer: 'Ratta', model: 'Supernote A5 X', os: 'Android 8.1 · ratta/a5x/xyz', screen: null})).toBe(
      'Ratta Supernote A5 X · Android 8.1',
    );
    expect(deviceLine({manufacturer: null, model: 'A5X', os: null, screen: null})).toBe('A5X');
    expect(deviceLine({manufacturer: null, model: null, os: null, screen: null})).toBeNull();
  });
});

describe('release tab and header', () => {
  const unreleased = {version: 'Unreleased', date: null, markdown: ''};
  const released = {version: '0.3.0', date: '2026-12-09', markdown: ''};

  it('names Unreleased after the release it is for', () => {
    expect(releaseTabLabel(unreleased, '0.5.0')).toBe('0.5.0');
    expect(releaseTabLabel(unreleased, null)).toBe('Unreleased');
    expect(releaseTabLabel(released, '0.5.0')).toBe('0.3.0');
    expect(releaseHeader(unreleased, '0.5.0')).toBe('0.5.0 (in progress)');
    expect(releaseHeader(unreleased, null)).toBe('Not yet released');
    expect(releaseHeader(released, null)).toBe('0.3.0 · 2026-12-09');
    expect(releaseHeader({...released, date: null}, null)).toBe('0.3.0');
  });
});

describe('changelogSegments', () => {
  it('turns headings, bullets and paragraphs into paged text', () => {
    const markdown = [
      'The Review becomes **one page**.',
      '',
      '### Added',
      '',
      '- Brackets: write `[` and `]`.',
      '  - nested point',
      '- A bullet that',
      '  continues here.',
      '',
      '### Fixed',
      '',
      '- Something.',
    ].join('\n');
    const segments = changelogSegments(markdown);
    expect(segmentsText(segments)).toBe(
      'The Review becomes one page.\n\nAdded\n• Brackets: write [ and ].\n    • nested point\n• A bullet that continues here.\n\nFixed\n• Something.',
    );
    expect(segments.filter(s => s.style === 'heading').map(s => s.text)).toEqual(['Added', 'Fixed']);
  });

  it('gives nothing for empty notes and handles CRLF', () => {
    expect(changelogSegments('')).toEqual([]);
    expect(segmentsText(changelogSegments('### Added\r\n- One\r\n'))).toBe('Added\n• One');
  });
});
