import {ELEMENT_TYPE_TITLE, TEXT_TYPE_NORMAL} from '../../src/domain/textboxModel';

/** Our NOTE titles, page by page (#111): a page that fails doesn't stop the ones after it. */

const mockPages = new Map<number, unknown[]>();
const mockInserted: unknown[][] = [];
let mockFailing: number | null = null;
jest.mock('sn-plugin-lib', () => ({PluginCommAPI: {}, PluginFileAPI: {}, PluginNoteAPI: {}, PluginManager: {}}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/supernote/noteElements', () => ({
  readPageElements: async (_note: string, page: number) => mockPages.get(page) ?? [],
  deletePageElements: async () => undefined,
  saveNote: async () => undefined,
}));
jest.mock('../../src/supernote/noteTitles', () => ({
  insertTitles: async (_note: string, page: number, titles: Array<{textBoxNum: number; style: number}>) => {
    if (page === mockFailing) {
      throw new Error('105');
    }
    mockInserted.push([page, titles.map(title => [title.textBoxNum, title.style])]);
  },
}));

import {restoreTitles, syncTitles} from '../../src/actions/titleSync';

const heading = (numInPage: number, text: string) => ({
  type: TEXT_TYPE_NORMAL,
  layerNum: 0,
  numInPage,
  textBox: {textContentFull: text, textRect: {left: 0, top: 0, right: 500, bottom: 60}},
});

describe('syncTitles', () => {
  beforeEach(() => {
    mockPages.clear();
    mockInserted.length = 0;
    mockFailing = null;
    [0, 1, 2].forEach(page => mockPages.set(page, [heading(1, `# Page ${page}`)]));
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('goes on after a page that fails and names it', async () => {
    mockFailing = 1;
    expect(await syncTitles('/n', [0, 1, 2])).toEqual({added: 2, removed: 0, failed: [1]});
    expect(mockInserted.map(([page]) => page)).toEqual([0, 2]);
    expect(await restoreTitles('/n', 3)).toBe(
      '2 titles added. The titles on page 2 could not be set: Restore titles in Settings tries again.',
    );
  });

  it('adds nothing where the title is there already', async () => {
    const title = {X: 0, Y: 0, width: 500, height: 60, style: 1};
    mockPages.set(0, [heading(1, '# A'), {type: ELEMENT_TYPE_TITLE, numInPage: 2, title, userData: 'tbt:b:{"v":1,"id":"b-t","k":"t","h":1}'}]);
    expect(await syncTitles('/n', [0])).toEqual({added: 0, removed: 0, failed: []});
  });
});
