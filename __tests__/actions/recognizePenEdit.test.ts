import {WAITING_RECOGNITION, type PenEditEntry, type PenEditIndex} from '../../src/domain/penEditModel';

jest.mock('react-native-fs', () => ({}));
jest.mock('sn-plugin-lib', () => ({PluginCommAPI: {}, PluginFileAPI: {}, PluginNoteAPI: {}, PluginManager: {}}));

const mockIndex: {current: PenEditIndex} = {current: {version: 1, entries: []} as unknown as PenEditIndex};
jest.mock('../../src/storage/penEditStore', () => ({
  readPenEditIndex: async () => ({index: mockIndex.current, warning: null}),
  changePenEditIndex: async (change: (index: PenEditIndex) => PenEditIndex) => {
    mockIndex.current = change(mockIndex.current);
    return mockIndex.current;
  },
  readPenEditStrokes: async () => ({id: 'a', strokes: [{points: [1, 2]}], pageSize: {width: 1, height: 1}}),
}));
const mockRecognize = jest.fn();
jest.mock('../../src/supernote/strokeRecognition', () => ({
  recognizeStrokes: (...args: unknown[]) => mockRecognize(...args),
}));

import {recognizePenEdit} from '../../src/actions/penEditReview';
import {markRecognitionInFlight} from '../../src/actions/recognitionInFlight';

const entry = {
  id: 'a',
  kind: 'insertion',
  notePath: '/n.note',
  page: 0,
  number: 1,
  createdAt: '2026-12-09T00:00:00.000Z',
  rect: {left: 0, top: 0, right: 1, bottom: 1},
  strokeRects: [],
  iconRect: {left: 0, top: 0, right: 1, bottom: 1},
  strokesTagged: true,
  mark: null,
  hasPicture: false,
  recognition: {...WAITING_RECOGNITION},
  correctedText: null,
  state: 'active',
  awaitingMark: null,
  edges: null,
} as unknown as PenEditEntry;

describe('recognizePenEdit after a background recognition', () => {
  beforeEach(() => {
    mockIndex.current = {...mockIndex.current, entries: [entry]};
    mockRecognize.mockReset();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it('starts no recognition of its own when the background one it waited for was cancelled', async () => {
    const finished = markRecognitionInFlight('a', Promise.resolve(null));
    const state = await recognizePenEdit('a', 0);
    finished();
    expect(mockRecognize).not.toHaveBeenCalled();
    expect(state?.status).toBe('waiting');
  });

  it('recognizes when nothing runs in the background', async () => {
    mockRecognize.mockResolvedValue({text: 'hello', error: null, ms: 5, cancelled: false});
    const state = await recognizePenEdit('a', 0);
    expect(mockRecognize).toHaveBeenCalledTimes(1);
    expect(state?.status).toBe('done');
  });
});
