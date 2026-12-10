import {ELEMENT_TYPE_STROKE, TEXT_TYPE_NORMAL} from '../../src/domain/textboxModel';

jest.mock('sn-plugin-lib', () => ({PluginCommAPI: {}, PluginFileAPI: {}, PluginNoteAPI: {}, PluginManager: {}}));
const mockPages = new Map<number, unknown[]>();
const mockRead: number[] = [];
const mockRecycled: unknown[][] = [];
jest.mock('../../src/supernote/noteElements', () => ({
  readPageElements: async (_note: string, page: number) => {
    mockRead.push(page);
    return mockPages.get(page) ?? [];
  },
}));
jest.mock('../../src/supernote/sdkElements', () => ({
  recycleElements: async (elements: unknown[]) => {
    mockRecycled.push(elements);
  },
}));

import {hasLooseHandwriting, readTouchedPages} from '../../src/actions/rewriteCheck';

const textbox = (numInPage: number) => ({
  type: TEXT_TYPE_NORMAL,
  layerNum: 0,
  numInPage,
  uuid: `t${numInPage}`,
  textBox: {textContentFull: 'Text', textRect: {left: 0, top: 0, right: 100, bottom: 20}},
});
const stroke = {type: ELEMENT_TYPE_STROKE, layerNum: 0, numInPage: 9, uuid: 's'};

describe('readTouchedPages', () => {
  beforeEach(() => {
    mockPages.clear();
    mockRead.length = 0;
    mockRecycled.length = 0;
  });

  it('lists unread pages without reading them, and edits waiting on pages it reads', async () => {
    mockPages.set(1, [textbox(1)]);
    const result = await readTouchedPages('/n.note', [0, 1], {unread: [0], pendingByPage: new Map([[1, 2]])}, () => null);
    expect(mockRead).toEqual([1]);
    expect(result.blockers.map(blocker => [blocker.page, blocker.kind])).toEqual([
      [0, 'unread'],
      [1, 'edits'],
    ]);
  });

  it("adds the caller's blocker for a page and gives every page read back", async () => {
    mockPages.set(0, [textbox(1), stroke]);
    mockPages.set(1, [textbox(1)]);
    const result = await readTouchedPages('/n.note', [0, 1], {unread: [], pendingByPage: new Map()}, (page, elements) =>
      hasLooseHandwriting(elements) ? {page, kind: 'handwriting', reason: 'in the way'} : null,
    );
    expect(result.blockers).toEqual([{page: 0, kind: 'handwriting', reason: 'in the way'}]);
    expect(mockRecycled).toHaveLength(2);
    expect(result.takeover).toBe(0);
  });
});
