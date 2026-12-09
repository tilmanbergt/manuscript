import RNFS from 'react-native-fs';
import {writeTextAtomic} from './jsonFile';
import {pluginFolder} from './pluginFiles';
import {buildBackupDir, buildBackupPath} from '../domain/backupPaths';
import type {BackupPayload} from '../domain/backupPayload';
import {pruneBackups} from './housekeepingStore';

/**
 * Writes the backup JSON into the plugin's backup folder before a change. Older backups beyond the limits go right after (technical-design-housekeeping.md);
 * a failure there is logged and never stops the action.
 */

export async function writeBackupFile(payload: BackupPayload): Promise<{backupPath: string}> {
  const pluginDir = await pluginFolder().catch(() => {
    throw new Error('Could not find the plugin folder for the backup. Nothing was changed.');
  });
  const backupDir = buildBackupDir(pluginDir);
  await RNFS.mkdir(backupDir);

  const backupPath = buildBackupPath(pluginDir, payload.action, payload.createdAt);
  await writeTextAtomic(backupPath, JSON.stringify(payload, null, 2));

  await pruneBackups().catch(error => console.warn('[Housekeeping] backups not pruned', String(error)));

  return {backupPath};
}
