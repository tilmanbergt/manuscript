import {logError, logInfo, logWarn} from '../../src/utils/log';

describe('the logger', () => {
  afterEach(() => jest.restoreAllMocks());

  it('puts the module in front, errors as their message and objects as JSON', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    logWarn('PenEdit', 'tag failed', new Error('no page'), {page: 3}, 7, null);
    expect(warn).toHaveBeenCalledWith('[PenEdit] tag failed', 'Error: no page', '{"page":3}', '7', 'null');
  });

  it('never fails on a detail that has no JSON', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const circular: {self?: unknown} = {};
    circular.self = circular;
    logInfo('Test', 'odd detail', circular);
    expect(log).toHaveBeenCalledWith('[Test] odd detail', '[object Object]');
  });

  it('writes errors as errors', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    logError('UrlImport', 'failed');
    expect(error).toHaveBeenCalledWith('[UrlImport] failed');
  });
});
