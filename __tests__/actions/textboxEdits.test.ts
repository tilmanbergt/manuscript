import {formatBlockTag} from '../../src/domain/blockTag';
import {TEXT_TYPE_NORMAL} from '../../src/domain/textboxModel';

/** Every host call that changes the note, in order. */
const mockCalls: unknown[][] = [];
let mockLasso: unknown[] = [];
let mockInsertAnswer: unknown = {success: true, result: true};
let mockSaved = true;

jest.mock('sn-plugin-lib', () => ({
  TextBox: class {},
  PluginManager: {},
  PluginCommAPI: {
    getCurrentFilePath: async () => ({success: true, result: '/n.note'}),
    getCurrentPageNum: async () => ({success: true, result: 3}),
    getLassoElements: async () => ({success: true, result: mockLasso}),
    deleteLassoElements: async () => {
      mockCalls.push(['deleteLasso']);
      return {success: true, result: true};
    },
    createElement: async (type: number) => ({success: true, result: {type, uuid: 'new'}}),
    insertPageElements: async (elements: Array<{userData?: string; textBox: {textContentFull: string}}>, page: number) => {
      mockCalls.push(['insert', page, elements.map(element => [element.textBox.textContentFull, element.userData ?? null])]);
      return mockInsertAnswer;
    },
    recycleElement: () => undefined,
    setLassoBoxState: async () => ({success: true}),
  },
  PluginFileAPI: {
    getPageSize: async () => ({success: true, result: {width: 1404, height: 1872}}),
    getElements: async () => ({success: true, result: mockLasso}),
  },
  PluginNoteAPI: {
    insertText: async (insert: {textContentFull: string}) => {
      mockCalls.push(['insertText', insert.textContentFull]);
      return {success: true, result: true};
    },
    saveCurrentNote: async () => {
      mockCalls.push(['save']);
      return {success: true, result: mockSaved};
    },
  },
}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/storage/backupFile', () => ({backupBeforeChange: async () => ({backupPath: null})}));
jest.mock('../../src/supernote/textboxMetrics', () => ({
  estimateTextboxHeight: async () => 60,
  resetFontWarnings: () => undefined,
  getFontWarning: () => null,
}));

import {performTextboxAction} from '../../src/actions/textboxEdits';

const textbox = (numInPage: number, text: string, top: number, userData?: string) => ({
  type: TEXT_TYPE_NORMAL,
  layerNum: 0,
  numInPage,
  uuid: `t${numInPage}`,
  userData,
  textBox: {textContentFull: text, textRect: {left: 100, top, right: 900, bottom: top + 200}, fontSize: 36, fontPath: '/f.ttf'},
});
const linked = formatBlockTag({v: 1, id: 'b-one', s: 'src', i: 4, d: 1});
const other = formatBlockTag({v: 1, id: 'b-two', s: 'src', i: 5});

describe('Join and Split keep the block (#113)', () => {
  beforeEach(() => {
    mockCalls.length = 0;
    mockInsertAnswer = {success: true, result: true};
    mockSaved = true;
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('Join: the joined textbox stays the first block, with its status, file block and heading mark', async () => {
    mockLasso = [textbox(1, 'The first one.', 100, linked), textbox(2, 'The second one.', 400, other)];
    const result = await performTextboxAction('join');
    expect(result.message).toBe('Joined 2 textboxes into one.');
    expect(mockCalls).toEqual([['deleteLasso'], ['insert', 3, [['The first one. The second one.', linked]]], ['save']]);
  });

  it('Split: the first part stays the block, the others are new text', async () => {
    mockLasso = [textbox(1, 'The first one. The second one.', 100, linked)];
    const result = await performTextboxAction('split');
    expect(result.message).toBe('Split one textbox into 2 textboxes.');
    expect(mockCalls).toEqual([['deleteLasso'], ['insert', 3, [['The first one.', linked], ['The second one.', null]]], ['save']]);
  });

  it('puts the text back without the tag when NOTE refuses the tagged textbox, and says so', async () => {
    mockInsertAnswer = {success: false, error: {message: '105'}};
    mockLasso = [textbox(1, 'The first one. The second one.', 100, linked)];
    const result = await performTextboxAction('split');
    expect(mockCalls.slice(2)).toEqual([['insertText', 'The first one.'], ['insertText', 'The second one.'], ['save']]);
    expect(result.message).toBe('Split one textbox into 2 textboxes. Its status and its link to a file could not be kept.');
  });

  it('says when NOTE did not save', async () => {
    mockSaved = false;
    mockLasso = [textbox(1, 'The first one. The second one.', 100)];
    expect((await performTextboxAction('split')).message).toContain('NOTE did not confirm');
  });

  it('text joined to a placeholder or a file name stays text of its own', async () => {
    for (const k of ['x', 'f'] as const) {
      mockCalls.length = 0;
      mockLasso = [textbox(1, '[table]', 100, formatBlockTag({v: 1, id: 'b-x', s: 'src', i: 1, k})), textbox(2, 'The second one.', 400, other)];
      await performTextboxAction('join');
      expect(mockCalls[1]).toEqual(['insert', 3, [[expect.stringContaining('The second one.'), null]]]);
    }
  });
});
