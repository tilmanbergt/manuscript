import {formatBlockTag, headingTitleTag} from '../../src/domain/blockTag';
import {ELEMENT_TYPE_TITLE, TEXT_TYPE_NORMAL} from '../../src/domain/textboxModel';

jest.mock('sn-plugin-lib', () => ({PluginCommAPI: {}, PluginFileAPI: {}, PluginNoteAPI: {}, PluginManager: {}}));
jest.mock('react-native-fs', () => ({}));

/** Every host call in order, as [name, page or pages, detail]. */
const mockCalls: unknown[][] = [];
const mockPages = new Map<number, unknown[]>();
const mockRecycled: unknown[][] = [];
const mockTitlePages: number[][] = [];
let mockBackupsOn = true;
let mockFailed = '';
jest.mock('../../src/supernote/noteElements', () => ({
  saveNote: async () => mockCalls.push(['save']),
  readPageElements: async (_note: string, page: number) => {
    mockCalls.push(['read', page]);
    return mockPages.get(page) ?? [];
  },
  readNotePageCount: async () => 9,
  modifyPageElements: async (_note: string, page: number, elements: Array<{numInPage: number}>) =>
    mockCalls.push(['modify', page, elements.map(element => element.numInPage)]),
  deletePageElements: async (_note: string, page: number, nums: number[]) => mockCalls.push(['delete', page, nums]),
}));
jest.mock('../../src/supernote/noteTextInsertion', () => ({
  insertNotePages: async (_note: string, at: number, count: number) => mockCalls.push(['insertPages', at, count]),
  appendNotePages: async (_note: string, at: number, count: number) => mockCalls.push(['appendPages', at, count]),
  removeNotePages: async (_note: string, pages: number[]) => mockCalls.push(['removePages', pages]),
  insertTextboxesIntoFile: async (_note: string, page: number, items: Array<{text: string}>) =>
    mockCalls.push(['insert', page, items.map(item => item.text)]),
}));
jest.mock('../../src/supernote/sdkElements', () => ({
  recycleElements: async (elements: unknown[]) => mockRecycled.push(elements),
}));
jest.mock('../../src/storage/backupFile', () => ({
  backupBeforeChange: async (build: () => unknown) => {
    if (!mockBackupsOn) {
      return {backupPath: null};
    }
    await build();
    mockCalls.push(['backup']);
    return {backupPath: '/backups/b.json'};
  },
}));
jest.mock('../../src/actions/manuscriptCache', () => ({
  rememberWrittenPages: (_note: string, _count: number, pages: number[]) => mockCalls.push(['remember', pages]),
}));
jest.mock('../../src/actions/titleSync', () => ({
  takeOverTitles: () => ({pages: new Map(), backup: []}),
  unwrittenMarked: () => [],
}));
jest.mock('../../src/actions/ownElements', () => ({
  syncOwnElements: async (_note: string, pages: number[]) => {
    mockTitlePages.push(pages);
    return {changed: [], failed: mockFailed};
  },
}));

import {rewritePages, type PageRewrite} from '../../src/actions/pageRewrite';

const textbox = (numInPage: number, text: string) => ({
  type: TEXT_TYPE_NORMAL,
  layerNum: 0,
  numInPage,
  uuid: `t${numInPage}`,
  textBox: {textContentFull: text, textRect: {left: 0, top: 0, right: 100, bottom: 20}},
});

/** Page 1 keeps textbox 1 in place and moves textbox 2 to a page inserted before page 2. */
const rewrite = (text = 'Two'): PageRewrite => ({
  reason: 'testing',
  pages: [1, 2],
  blocks: [
    {key: 'a', page: 1, numInPage: 1, text: 'One'},
    {key: 'b', page: 1, numInPage: 2, text},
  ],
  insert: {at: 2, count: 1},
  append: 1,
  edits: (found, {at}) => ({
    modify: new Map([[1, [found.get('a') as never]]]),
    remove: new Map([[1, [2]]]),
    inserts: new Map([[at(2) - 1, [{text: 'Two', rect: {left: 0, top: 0, right: 1, bottom: 1}, userData: null, style: {} as never}]]]),
  }),
  remove: [5],
  titles: ({pageCount, written, at}) => [pageCount, ...written, at(2)],
});

describe('rewritePages', () => {
  beforeEach(() => {
    mockCalls.length = 0;
    mockRecycled.length = 0;
    mockTitlePages.length = 0;
    mockBackupsOn = true;
    mockPages.clear();
    mockPages.set(1, [textbox(1, 'One'), textbox(2, 'Two')]);
    mockPages.set(2, [textbox(1, 'Three')]);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('saves, reads, backs up, adds pages, changes each page and writes the new textboxes in that order', async () => {
    const result = await rewritePages('/n.note', 5, rewrite(), () => undefined);
    expect(result).toEqual({backupPath: '/backups/b.json', takenOver: 0, titlesNote: ''});
    expect(mockCalls).toEqual([
      ['save'],
      ['read', 1],
      ['read', 2],
      ['backup'],
      ['insertPages', 2, 1],
      ['appendPages', 6, 1],
      ['remember', [2, 6]],
      ['modify', 1, [1]],
      ['delete', 1, [2]],
      ['modify', 3, []],
      ['delete', 3, []],
      ['insert', 2, ['Two']],
      ['removePages', [5]],
    ]);
    // 5 pages + 1 inserted + 1 appended - 1 removed; page 2 is page 3 after the insert.
    expect(mockTitlePages).toEqual([[6, 2, 3]]);
    expect(mockRecycled).toHaveLength(2);
  });

  it('changes the pages the same way without a backup while backups are off', async () => {
    mockBackupsOn = false;
    const result = await rewritePages('/n.note', 5, rewrite(), () => undefined);
    expect(result).toEqual({backupPath: null, takenOver: 0, titlesNote: ''});
    expect(mockCalls.map(call => call[0])).toEqual([
      'save', 'read', 'read', 'insertPages', 'appendPages', 'remember', 'modify', 'delete', 'modify', 'delete', 'insert', 'removePages',
    ]);
  });

  it('removes our title over a heading that gets a new text, and no other title', async () => {
    const title = (numInPage: number, top: number, own: boolean) => ({
      type: ELEMENT_TYPE_TITLE,
      numInPage,
      userData: own ? formatBlockTag(headingTitleTag(1, new Date(0))) : null,
      title: {X: 0, Y: top, width: 100, height: 20, style: 1},
    });
    mockPages.set(1, [textbox(1, 'One'), textbox(2, 'Two'), title(3, 0, true), title(4, 200, true), title(5, 0, false)]);
    await rewritePages('/n.note', 5, {...rewrite(), retitle: ['a']}, () => undefined);
    expect(mockCalls).toContainEqual(['delete', 1, [2, 3]]);
  });

  it('passes on what the titles and links could not do (#111)', async () => {
    mockFailed = ' The titles on pages 3, 7 could not be set.';
    const result = await rewritePages('/n.note', 5, rewrite(), () => undefined);
    mockFailed = '';
    expect(result.titlesNote).toBe(' The titles on pages 3, 7 could not be set.');
  });

  it('refuses before the backup when a textbox changed since it was read, and recycles what it read', async () => {
    await expect(rewritePages('/n.note', 5, rewrite('Changed'), () => undefined)).rejects.toThrow(
      'A textbox on page 2 changed since the outline was read. Read it again.',
    );
    expect(mockCalls.map(call => call[0])).toEqual(['save', 'read', 'read']);
    expect(mockRecycled).toHaveLength(2);
  });
});
