import {fingerprint} from '../../src/domain/fingerprint';
import {sourceImportBlocks, summarizeTextboxImportBlocks} from '../../src/domain/importParsing';
import type {TextboxImportStructureSettings} from '../../src/domain/importSettings';
import {parseSourceBlocks, type SourceLines} from '../../src/domain/sourceBlocks';
import {regenerateSource, type SourceItem} from '../../src/domain/sourceExport';
import {parseSourceRecord, serializeSourceRecord, type SourceRecord} from '../../src/domain/sourceRecord';
import {newLinkedFolder, newNoteLinks, parseNoteLinks, serializeNoteLinks} from '../../src/domain/noteLinks';

const STRUCTURE: TextboxImportStructureSettings = {
  paragraphSeparator: 'blankLine',
  paragraph: {fontSize: 36, bold: false},
  heading1: {fontSize: 60, bold: true},
  heading2: {fontSize: 48, bold: true},
  heading3: {fontSize: 40, bold: false},
  fontPath: '/system/fonts/DroidSansFallbackFull.ttf',
};

const TEXT = '# Title\r\n\r\nFirst paragraph\nstill first.\n\n  \n## Part two \n\nSecond.\n\n#### Too deep\n\n#NoSpace';

/** A file with one paragraph per line, a list and a table between them. */
const LINES = 'Intro line one.\nIntro line two.\n\n- item a\n- item b\n\n| x | y |\n|---|---|\n| 1 | 2 |\n\nLast line one.\nLast line two.\n';

function plain(text: string, lines: SourceLines = 'blank') {
  return sourceImportBlocks(parseSourceBlocks(text, {lines}).blocks, STRUCTURE, undefined, {original: text});
}

function record(original: string, lines: SourceLines): SourceRecord {
  const parsed = parseSourceBlocks(original, {lines});
  return {
    version: 1,
    sourceId: 's-1',
    filePath: '/storage/emulated/0/INBOX/Lines.txt',
    notePath: '/storage/emulated/0/Note/Lines.note',
    importedAt: '2026-12-09T10:00:00.000Z',
    original,
    eol: parsed.eol,
    ...(parsed.lines === 'each' ? {lines: 'each' as const} : {}),
    frontmatterEnd: parsed.frontmatterEnd,
    blocks: parsed.blocks,
    removedProtected: [],
    lastWrittenAt: null,
    lastWrittenText: null,
    fileFingerprint: fingerprint(original),
  };
}

function imported(r: SourceRecord): SourceItem[] {
  return r.blocks.map(block => ({
    page: 0,
    text: block.text,
    tag: {v: 1, id: `b-${block.index}`, s: r.sourceId, i: block.index, ...(block.role === 'protected' ? {k: 'x' as const} : {})},
  }));
}

describe('import without a link', () => {
  it('makes one textbox per block, headings recognized, deeper levels in the ### style', () => {
    expect(plain(TEXT)).toEqual([
      {role: 'heading1', text: '# Title', fontSize: 60, bold: true},
      {role: 'paragraph', text: 'First paragraph\nstill first.', fontSize: 36, bold: false},
      {role: 'heading2', text: '## Part two', fontSize: 48, bold: true},
      {role: 'paragraph', text: 'Second.', fontSize: 36, bold: false},
      {role: 'heading3', text: '#### Too deep', fontSize: 40, bold: false},
      {role: 'paragraph', text: '#NoSpace', fontSize: 36, bold: false},
    ]);
  });

  it('brings a table in as text, not as a placeholder, and leaves the front matter out', () => {
    const blocks = plain('---\ntitle: T\n---\n\nBefore.\n\n| a | b |\n|---|---|\n| 1 | 2 |  \n');
    expect(blocks.map(block => block.text)).toEqual(['Before.', '| a | b |\n|---|---|\n| 1 | 2 |']);
    expect(blocks.some(block => block.placeholder || block.sourceIndex !== undefined)).toBe(false);
  });

  it('counts blocks by role', () => {
    expect(summarizeTextboxImportBlocks(plain(TEXT))).toEqual({
      blockCount: 6,
      paragraphCount: 3,
      headingCount: 3,
      h1Count: 1,
      h2Count: 1,
      h3Count: 1,
    });
  });
});

describe('paragraphs: blank line between or each line', () => {
  it('reads the same file both ways; lists and tables keep their extent', () => {
    expect(plain(LINES, 'blank').map(block => block.text)).toEqual([
      'Intro line one.\nIntro line two.',
      '- item a\n- item b',
      '| x | y |\n|---|---|\n| 1 | 2 |',
      'Last line one.\nLast line two.',
    ]);
    expect(plain(LINES, 'each').map(block => block.text)).toEqual([
      'Intro line one.',
      'Intro line two.',
      '- item a\n- item b',
      '| x | y |\n|---|---|\n| 1 | 2 |',
      'Last line one.',
      'Last line two.',
    ]);
  });

  it('keeps headings and code blocks whole in each-line mode', () => {
    const {blocks} = parseSourceBlocks('# H\nline\n```\na\nb\n```\nafter\n', {lines: 'each'});
    expect(blocks.map(block => [block.role, block.text])).toEqual([
      ['heading', '# H'],
      ['paragraph', 'line'],
      ['protected', '⟦Code · 4 lines · kept as is⟧'],
      ['paragraph', 'after'],
    ]);
  });

  it('writes an untouched linked import back byte for byte in both modes', () => {
    for (const lines of ['blank', 'each'] as const) {
      for (const text of [LINES, LINES.replace(/\n/g, '\r\n')]) {
        const r = record(text, lines);
        const result = regenerateSource(r, imported(r));
        expect(result.text).toBe(text);
        expect(result.identical).toBe(true);
      }
    }
  });

  it('separates a new paragraph by one line break in an each-line file, by a blank line otherwise', () => {
    const each = record('One.\nTwo.\n', 'each');
    expect(regenerateSource(each, [...imported(each), {page: 0, text: 'Three.', tag: null}]).text).toBe('One.\nTwo.\nThree.\n');
    const moved = imported(each).reverse();
    expect(regenerateSource(each, moved).text).toBe('Two.\nOne.\n');
    const blank = record('One.\n\nTwo.\n', 'blank');
    expect(regenerateSource(blank, [...imported(blank), {page: 0, text: 'Three.', tag: null}]).text).toBe('One.\n\nTwo.\n\nThree.\n');
  });

  it('remembers each-line mode in the file record and the folder link, and nothing for blank lines', () => {
    const each = record('One.\nTwo.\n', 'each');
    expect(parseSourceRecord(serializeSourceRecord(each))?.lines).toBe('each');
    expect(parseSourceRecord(serializeSourceRecord(record('One.\n', 'blank')))).not.toHaveProperty('lines');
    const folder = (lines: SourceLines) => newNoteLinks('/n.note', 'folder', newLinkedFolder('/storage/emulated/0/Essays', true, [], lines));
    expect(parseNoteLinks(serializeNoteLinks(folder('each')))?.folder?.lines).toBe('each');
    expect(parseNoteLinks(serializeNoteLinks(folder('blank')))?.folder).not.toHaveProperty('lines');
  });
});
