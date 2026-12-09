import {saveSucceeded} from '../../src/supernote/sdkResult';

describe('saveSucceeded', () => {
  it('is true for a save with result true', () => {
    expect(saveSucceeded({success: true, result: true})).toBe(true);
  });

  it('is false when NOTE reports result false, even with success', () => {
    expect(saveSucceeded({success: true, result: false})).toBe(false);
  });

  it('is false for success false, an error or no answer', () => {
    expect(saveSucceeded({success: false, result: true})).toBe(false);
    expect(saveSucceeded({success: false, error: {code: 105, message: 'busy'}})).toBe(false);
    expect(saveSucceeded(null)).toBe(false);
    expect(saveSucceeded(undefined)).toBe(false);
  });

  it('counts success without result as saved and logs that once', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(saveSucceeded({success: true})).toBe(true);
    expect(saveSucceeded({success: true})).toBe(true);
    expect(log.mock.calls.filter(call => call[0] === '[SdkResult] save: no result')).toHaveLength(1);
    log.mockRestore();
  });
});
