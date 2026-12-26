import {penEditUserData} from '../../src/domain/penEditTags';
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

import {looseHandwriting, readTouchedPages} from '../../src/actions/rewriteCheck';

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
      looseHandwriting(elements).inTheWay ? {page, kind: 'handwriting', reason: 'in the way'} : null,
    );
    expect(result.blockers).toEqual([{page: 0, kind: 'handwriting', reason: 'in the way'}]);
    expect(mockRecycled).toHaveLength(2);
    expect(result.takeover).toBe(0);
  });
});

describe('looseHandwriting', () => {
  const dot = (numInPage: number, userData?: string) => ({
    ...stroke,
    numInPage,
    userData,
    recognizeResult: {up_left_point_x: 600, up_left_point_y: 900, down_right_point_x: 612, down_right_point_y: 910},
  });
  const loose = (...elements: unknown[]) => looseHandwriting(elements as never);

  it('leaves a small stray mark out, counted; anything else is in the way (#112)', () => {
    expect(loose(textbox(1))).toEqual({inTheWay: false, stray: 0});
    expect(loose(textbox(1), dot(2))).toEqual({inTheWay: false, stray: 1});
    // A stroke whose place is unknown, a picture or shape of any size, a tagged stroke.
    expect(loose(dot(2), stroke)).toEqual({inTheWay: true, stray: 1});
    expect(loose({...dot(3), type: 200})).toEqual({inTheWay: true, stray: 0});
    expect(loose({...dot(3), type: 700})).toEqual({inTheWay: true, stray: 0});
    expect(loose(dot(4, penEditUserData('pe-20261214-100000-001', 'stroke')))).toEqual({inTheWay: true, stray: 0});
  });
});
