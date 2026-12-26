import RNFS from 'react-native-fs';
import {pluginFolder} from './pluginFiles';
import {buildBlockStatusPath} from '../domain/backupPaths';
import {writeTextAtomic} from './jsonFile';
import {
  parseBlockStatuses,
  serializeBlockStatuses,
  type BlockStatus,
} from '../domain/outlineModel';
import {logWarn} from '../utils/log';

/**
 * The Outline's block statuses in `<plugin folder>/block-status.json` (technical-design-manuscript.md
 * §5.2): block id → open, review or final. Kept in the plugin only; a missing or unreadable file
 * means every block is open. Written through a temporary file (`jsonFile.ts`).
 */

async function statusPath(): Promise<string> {
  return buildBlockStatusPath(await pluginFolder());
}

export async function readBlockStatuses(): Promise<Record<string, BlockStatus>> {
  try {
    const path = await statusPath();
    return (await RNFS.exists(path)) ? parseBlockStatuses(await RNFS.readFile(path, 'utf8')) : {};
  } catch (error) {
    logWarn('BlockStatus', 'statuses not read', error);
    return {};
  }
}

export async function writeBlockStatus(id: string, status: BlockStatus): Promise<Record<string, BlockStatus>> {
  const path = await statusPath();
  const statuses = {...(await readBlockStatuses()), [id]: status};
  await writeTextAtomic(path, serializeBlockStatuses(statuses));
  return statuses;
}
