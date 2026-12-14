import type {Element} from 'sn-plugin-lib';
import {parsePenEditEntry, type PenEditEntry, type PenEditIndex} from '../../src/domain/penEditModel';
import {penEditUserData} from '../../src/domain/penEditTags';

jest.mock('sn-plugin-lib', () => ({PluginCommAPI: {}, PluginFileAPI: {}, PluginNoteAPI: {}, PluginManager: {}}));
jest.mock('react-native-fs', () => ({}));

/**
 * Pick a mark in the Review (technical-design-pick-mark-in-review.md §4): the strokes of a mark the
 * Review found become the "?" text's mark, through the same steps as Select mark.
 */

const ID = 'pe-20261214-100000-001';
const mockCalls: unknown[][] = [];
let mockIndex: PenEditIndex;
let mockElements: Element[] = [];
const mockPoints = new Map<number, number[]>();

jest.mock('../../src/storage/penEditStore', () => ({
  readPenEditIndex: async () => ({index: mockIndex}),
  changePenEditIndex: async (change: (index: PenEditIndex) => PenEditIndex) => {
    mockIndex = change(mockIndex);
    mockCalls.push(['index']);
  },
}));
jest.mock('../../src/storage/settingsFile', () => ({
  getSettings: () => ({experimental: {drawnNumbers: true}, diagnostics: {logTagSteps: false}}),
}));
jest.mock('../../src/supernote/noteElements', () => ({
  readPageElements: async () => mockElements,
  readPageSizeForDiagnostics: async () => ({width: 1404, height: 1872}),
}));
jest.mock('../../src/supernote/lassoRead', () => ({
  readStoredStroke: async (element: Element) => ({points: mockPoints.get(element.numInPage) ?? []}),
}));
jest.mock('../../src/supernote/penEditElements', () => ({
  tagUserStrokes: async (_page: number, _id: string, strokes: Array<{element: Element; role: string}>) => {
    mockCalls.push(['tag', strokes.map(item => [item.element.numInPage, item.role])]);
    return {tagged: true, error: null, ms: 0};
  },
  setSnippetNumber: async (_note: string, _page: number, _id: string, number: number | null) => {
    mockCalls.push(['number', number]);
    return {changed: true, error: null};
  },
  insertTagElements: async () => {
    mockCalls.push(['ring']);
    return {placed: true, saved: true, retried: false, error: null};
  },
}));

jest.mock('../../src/actions/sidemarkWrite', () => ({markBadges: () => ({badges: [], numbers: []})}));
jest.mock('../../src/actions/tagStepLog', () => ({startTagLog: async () => async () => undefined}));

// Imported after the mocks.
import {linkMarkFromReview} from '../../src/actions/attachMark';

function strike(numInPage: number, userData = ''): Element {
  const flat: number[] = [];
  for (let x = 300; x <= 520; x += 4) {
    flat.push(x, 500 + (x % 3));
  }
  mockPoints.set(numInPage, flat);
  return {
    uuid: `s${numInPage}`,
    numInPage,
    userData,
    stroke: {points: {}},
    recognizeResult: {up_left_point_x: 300, up_left_point_y: 498, down_right_point_x: 520, down_right_point_y: 504},
  } as unknown as Element;
}

function waiting(): PenEditEntry {
  return parsePenEditEntry({id: ID, kind: 'unpaired', notePath: '/n.note', page: 2, rect: {left: 600, top: 300, right: 900, bottom: 360}}) as PenEditEntry;
}

beforeEach(() => {
  mockCalls.length = 0;
  mockIndex = {version: 1, entries: [waiting()]};
});

describe('linkMarkFromReview', () => {
  it('links a free strike: the index first, then its tag, the number and the ring', async () => {
    mockElements = [strike(11)];
    await linkMarkFromReview(ID, [11]);
    expect(mockCalls).toEqual([['index'], ['tag', [[11, 'mark']]], ['number', 1], ['ring']]);
    expect(mockIndex.entries[0]).toMatchObject({kind: 'replacement', number: 1, mark: {kind: 'replace'}});
  });

  it('writes nothing when a stroke is gone or already belongs to tagged text', async () => {
    mockElements = [strike(11, penEditUserData('pe-20261214-100000-002', 'mark'))];
    await expect(linkMarkFromReview(ID, [11])).rejects.toThrow('The page changed');
    mockElements = [];
    await expect(linkMarkFromReview(ID, [11])).rejects.toThrow('The page changed');
    expect(mockCalls).toEqual([]);
  });

  it('refuses a text that is linked already', async () => {
    mockIndex = {version: 1, entries: [{...waiting(), mark: {kind: 'caret', caretRect: {left: 0, top: 0, right: 1, bottom: 1}}} as PenEditEntry]};
    mockElements = [strike(11)];
    await expect(linkMarkFromReview(ID, [11])).rejects.toThrow('already linked');
    expect(mockCalls).toEqual([]);
  });
});
