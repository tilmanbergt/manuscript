import RNFS from 'react-native-fs';
import {writeTextAtomic} from './jsonFile';
import {pluginFolder} from './pluginFiles';
import {loadSettings} from './settingsFile';
import {buildBackupDir, buildBackupPath} from '../domain/backupPaths';
import type {BackupPayload} from '../domain/backupPayload';
import {pruneBackups} from './housekeepingStore';
import {logWarn} from '../utils/log';

/**
 * The backup before a change to a note: written only when Settings → Diagnostics → Create a
 * backup before changes is on (technical-design-optional-backups.md). Every action goes through
 * `backupBeforeChange`, so none can skip the switch. Older backups beyond the limits go right
 * after a write (technical-design-housekeeping.md); a failure there is logged and never stops the
 * action.
 */

/**
 * Writes the backup if Settings asks for one; the payload is built only then, so an action reads
 * nothing extra for it while backups are off. A failed write throws: the action stops before it
 * changes anything.
 */
export async function backupBeforeChange(
  build: () => BackupPayload | Promise<BackupPayload>,
  onWrite?: () => void,
): Promise<{backupPath: string | null}> {
  const settings = await loadSettings();
  if (!settings.backup.beforeChanges) {
    return {backupPath: null};
  }
  onWrite?.();
  return writeBackupFile(await build());
}

async function writeBackupFile(payload: BackupPayload): Promise<{backupPath: string}> {
  const pluginDir = await pluginFolder().catch(() => {
    throw new Error('Could not find the plugin folder for the backup. Nothing was changed.');
  });
  const backupDir = buildBackupDir(pluginDir);
  await RNFS.mkdir(backupDir);

  const backupPath = buildBackupPath(pluginDir, payload.action, payload.createdAt);
  await writeTextAtomic(backupPath, JSON.stringify(payload, null, 2));

  await pruneBackups().catch(error => logWarn('Housekeeping', 'backups not pruned', error));

  return {backupPath};
}
