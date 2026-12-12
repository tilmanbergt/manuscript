/** The switch Create a backup before changes decides for every action (technical-design-optional-backups.md). */
const mockWrites: string[] = [];
let mockSettings = {backup: {beforeChanges: false}};
let mockWriteFails = false;

jest.mock('sn-plugin-lib', () => ({PluginManager: {}}));
jest.mock('react-native-fs', () => ({__esModule: true, default: {mkdir: async () => undefined}}));
jest.mock('../../src/storage/pluginFiles', () => ({pluginFolder: async () => '/plugin'}));
jest.mock('../../src/storage/settingsFile', () => ({loadSettings: async () => mockSettings}));
jest.mock('../../src/storage/housekeepingStore', () => ({pruneBackups: async () => undefined}));
jest.mock('../../src/storage/jsonFile', () => ({
  writeTextAtomic: async (path: string) => {
    if (mockWriteFails) {
      throw new Error('disk full');
    }
    mockWrites.push(path);
  },
}));

import {backupBeforeChange} from '../../src/storage/backupFile';
import type {BackupPayload} from '../../src/domain/backupPayload';

const payload: BackupPayload = {
  action: 'outline',
  createdAt: '2026-12-12T11:00:00.000Z',
  notePath: '/n.note',
  pages: [0],
  texts: [],
};

describe('backupBeforeChange', () => {
  beforeEach(() => {
    mockWrites.length = 0;
    mockWriteFails = false;
  });

  it('builds and writes nothing while backups are off', async () => {
    mockSettings = {backup: {beforeChanges: false}};
    const build = jest.fn(() => payload);
    const onWrite = jest.fn();
    await expect(backupBeforeChange(build, onWrite)).resolves.toEqual({backupPath: null});
    expect(build).not.toHaveBeenCalled();
    expect(onWrite).not.toHaveBeenCalled();
    expect(mockWrites).toEqual([]);
  });

  it('writes the backup in the plugin folder when switched on', async () => {
    mockSettings = {backup: {beforeChanges: true}};
    const onWrite = jest.fn();
    const result = await backupBeforeChange(async () => payload, onWrite);
    expect(result).toEqual({backupPath: '/plugin/textbox-action-backups/outline-2026-12-12T11-00-00-000Z.json'});
    expect(onWrite).toHaveBeenCalledTimes(1);
    expect(mockWrites).toEqual([result.backupPath]);
  });

  it('throws when the backup cannot be written, so the action stops before changing anything', async () => {
    mockSettings = {backup: {beforeChanges: true}};
    mockWriteFails = true;
    await expect(backupBeforeChange(() => payload)).rejects.toThrow('disk full');
  });
});
