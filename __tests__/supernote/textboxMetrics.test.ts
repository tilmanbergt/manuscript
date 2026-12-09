// The textbox height estimate (src/supernote/textboxMetrics.ts) logs no user text: policy §4,
// issue #24 (every estimate used to log the first 120 characters).
jest.mock('react-native', () => ({NativeModules: {}}));
jest.mock('sn-plugin-lib', () => ({}));

import {estimateTextboxHeight} from '../../src/supernote/textboxMetrics';

describe('estimateTextboxHeight', () => {
  it('logs none of the text it measures', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const height = await estimateTextboxHeight('A private sentence nobody should read in a log.', 500, 30);
    expect(height).toBeGreaterThan(0);
    expect(log.mock.calls.flat().join(' ')).not.toContain('private sentence');
    log.mockRestore();
  });
});
