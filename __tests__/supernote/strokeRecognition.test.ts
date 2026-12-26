const mockRecognizeElements = jest.fn();
const mockCancelRecognize = jest.fn();

jest.mock('sn-plugin-lib', () => ({
  PluginCommAPI: {
    createElement: jest.fn(async () => ({
      success: true,
      result: {uuid: 'u', stroke: {points: {setRange: async () => true, size: async () => 2, add: async () => true}}},
    })),
    recognizeElements: (...args: unknown[]) => mockRecognizeElements(...args),
    cancelRecognize: () => mockCancelRecognize(),
  },
}));
jest.mock('../../src/supernote/sdkElements', () => ({recycleByUuid: () => undefined}));

import {cancelRecognition, recognizeStrokes} from '../../src/supernote/strokeRecognition';

const stroke = {points: [1, 2, 3, 4], pressures: [], penColor: null, penType: null, thickness: null, layerNum: null};
const size = {width: 1404, height: 1872};

describe('recognizeStrokes and cancelRecognition', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockRecognizeElements.mockReset();
  });

  it('reports a recognition stopped by a cancel as cancelled, not as failed handwriting', async () => {
    let answer: (value: unknown) => void = () => undefined;
    mockRecognizeElements.mockImplementation(() => new Promise(resolve => (answer = resolve)));
    const running = recognizeStrokes([stroke as never], size, 0);
    await new Promise(resolve => setTimeout(resolve, 0));
    await cancelRecognition();
    answer({success: false, error: {code: 118, message: 'cancelled'}});
    const result = await running;
    expect(mockCancelRecognize).toHaveBeenCalled();
    expect(result.cancelled).toBe(true);
  });

  it('reports an error without a cancel as failed', async () => {
    mockRecognizeElements.mockResolvedValue({success: false, error: {code: 117, message: 'Recognition failed'}});
    const result = await recognizeStrokes([stroke as never], size, 0);
    expect(result.cancelled).toBe(false);
    expect(result.error).toContain('117');
  });

  it('keeps a text that arrived although a cancel came in', async () => {
    let answer: (value: unknown) => void = () => undefined;
    mockRecognizeElements.mockImplementation(() => new Promise(resolve => (answer = resolve)));
    const running = recognizeStrokes([stroke as never], size, 0);
    await new Promise(resolve => setTimeout(resolve, 0));
    await cancelRecognition();
    answer({success: true, result: 'hello'});
    expect(await running).toMatchObject({text: 'hello', error: null, cancelled: false});
  });
});
