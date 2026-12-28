import {clearNotesForTests} from '../../src/actions/note/noteStore';
import {addLinkedFiles, performTextboxImport} from '../../src/actions/textImport';
import {DEFAULT_TEXTBOX_IMPORT_SETTINGS, type TextboxImportSettings} from '../../src/domain/importSettings';
import {essay, FILE_PATH, linkedFile} from './exampleNotes';
import {box, noteNow, PLUGIN_DIR, setNote, state, type FakeElement} from './fakeNote';

jest.mock('sn-plugin-lib', () => require('./fakeNote').fakeSdk);
jest.mock('react-native-fs', () => require('./fakeNote').fakeFs);
jest.mock('../../src/utils/pause', () => ({pause: async () => undefined}));

/** What an import makes of a note and of the plugin's record of its files (technical-design-note-model.md §13.2). */

const INBOX = '/storage/emulated/0/INBOX';
const TEXT = [
  '# A journey',
  '',
  'It began on a Monday.',
  '',
  '## The first day',
  '',
  'Nothing happened. '.repeat(40).trim(),
  '',
  '```',
  'code',
  '```',
  '',
  ...Array.from({length: 12}, (_, index) => [`Paragraph ${index + 1} of the journey.`, '']).flat(),
  '# The end',
  '',
  'Home again.',
].join('\n');

const settings = (more: Partial<TextboxImportSettings> = {}): TextboxImportSettings => ({
  ...DEFAULT_TEXTBOX_IMPORT_SETTINGS,
  filePath: `${INBOX}/Journey.txt`,
  ...more,
});

const files = {[`${INBOX}/Journey.txt`]: TEXT, [`${INBOX}/Second.txt`]: 'Second file.\n\nIts text.'};

/** The ids the plugin makes are different every time; the first source is s-A, the next s-B. */
function named(lines: string[]): string {
  const text = lines.join('\n');
  const ids = [...new Set(text.match(/\bs-(?!1\b)[a-z0-9]{8,}/g) ?? [])];
  return ids.reduce((all, id, index) => all.split(id).join(`s-${String.fromCharCode(65 + index)}`), text);
}

/** The plugin's record of the note's files, and which files have one. */
function links(): string[] {
  return [...state.files]
    .filter(([path]) => path.startsWith(`${PLUGIN_DIR}/sources/`))
    .map(([path, text]) => {
      const {sources, mode, folder, filePath, blocks} = JSON.parse(text);
      return sources ? `links: ${mode} ${JSON.stringify(sources)}${folder ? ` ${folder.path} ordered ${folder.ordered}` : ''}` : `${path.split('/').pop()}: ${filePath}, ${blocks.length} blocks`;
    });
}

const start = (pages: FakeElement[][], more: Record<string, string> = {}) => {
  clearNotesForTests();
  setNote(pages, {...files, ...more});
};

const linkedNote = () => {
  const {pages, files: linked} = linkedFile();
  start(pages, linked);
};

type Case = [name: string, prepare: () => void, action: () => Promise<{message: string}>];

const CASES: Case[] = [
  ['onto new pages', () => start(essay().pages), () => performTextboxImport(settings({linkToFile: false}))],
  ['onto the empty page shown', () => start([[], [box('After it.', 200)]]), () => performTextboxImport(settings({linkToFile: false}))],
  ['linked', () => start([[]]), () => performTextboxImport(settings())],
  ['a second linked file', linkedNote, () => performTextboxImport(settings({filePath: `${INBOX}/Second.txt`}))],
  ['a folder in order', () => start([[]]), () => performTextboxImport(settings(), undefined, {path: INBOX, names: ['Second.txt', 'Journey.txt'], ordered: true, skipped: []})],
  ['files added to a linked note', linkedNote, () => addLinkedFiles([`${INBOX}/Second.txt`])],
  ['a file linked already', linkedNote, () => addLinkedFiles([FILE_PATH])],
];

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('recorded imports', () => {
  it.each(CASES)('%s', async (_name, prepare, action) => {
    prepare();
    const message = await action().then(
      result => result.message,
      (error: Error) => `Refused: ${error.message}`,
    );
    const index = state.files.get(`${INBOX}/index.txt`);
    expect(named([message, ...noteNow(), ...links(), ...(index ? [`index: ${index}`] : [])])).toMatchSnapshot();
  });
});


describe('an import NOTE refuses a step of', () => {
  it.each(['refuse', 'ignore'] as const)('leaves the note and its links as they were, or says it is partly there (%s)', async failure => {
    const run = () => performTextboxImport(settings({filePath: `${INBOX}/Second.txt`}));
    linkedNote();
    const before = [...noteNow(), ...links()];
    await run();
    const steps = state.changes;
    expect(steps).toBeGreaterThan(2);
    for (let failAt = 1; failAt <= steps; failAt++) {
      linkedNote();
      state.failAt = failAt;
      state.failure = failure;
      const message = await run().then(
        () => null,
        (error: Error) => error.message,
      );
      if (message !== null && !message.includes('only partly')) {
        expect([failAt, ...noteNow(), ...links()]).toEqual([failAt, ...before]);
      } else {
        expect([failAt, links().at(-1)]).toEqual([failAt, expect.stringMatching(/"s-1","s-/)]);
        expect([failAt, noteNow().filter(line => line.includes('Its text.'))]).toEqual([failAt, [expect.any(String)]]);
      }
    }
  });
});
