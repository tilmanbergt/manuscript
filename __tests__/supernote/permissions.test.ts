const mockHasPermission = jest.fn();
const mockRequestPermission = jest.fn();

jest.mock('sn-plugin-lib', () => ({
  PluginManager: {
    hasPermission: (...args: unknown[]) => mockHasPermission(...args),
    requestPermission: (...args: unknown[]) => mockRequestPermission(...args),
  },
}));

import {ensurePermissions} from '../../src/supernote/permissions';

const never = () => new Promise<never>(() => undefined);

describe('start-up permission check (#23)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockHasPermission.mockReset();
    mockRequestPermission.mockReset();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('passes at once when both permissions are granted', async () => {
    mockHasPermission.mockResolvedValue(true);
    await expect(ensurePermissions()).resolves.toBe(true);
    expect(mockRequestPermission).not.toHaveBeenCalled();
  });

  it('lets the dialog decide when the check hangs', async () => {
    mockHasPermission.mockImplementation(never);
    mockRequestPermission.mockResolvedValue(true);
    const result = ensurePermissions();
    await jest.advanceTimersByTimeAsync(8000);
    await jest.advanceTimersByTimeAsync(8000);
    await expect(result).resolves.toBe(true);
    expect(mockRequestPermission).toHaveBeenCalledTimes(2);
  });

  it('gives up when the dialog never answers, so the permission screen shows', async () => {
    mockHasPermission.mockResolvedValue(false);
    mockRequestPermission.mockImplementation(never);
    const result = ensurePermissions();
    await jest.advanceTimersByTimeAsync(120000);
    await expect(result).resolves.toBe(false);
  });
});
