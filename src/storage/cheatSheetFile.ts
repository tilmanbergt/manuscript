/**
 * The cheat sheet's PNG as a file (technical-design-release-readiness.md §6.2): in the plugin's
 * own folder for the host's insertImage, or copied to EXPORT when inserting is not possible.
 */
import RNFS from 'react-native-fs';
import {writeExportFile} from './exportFile';
import {pluginPath} from './pluginFiles';

export const CHEAT_SHEET_FILE = 'manuscript-cheatsheet.png';

/** Writes the PNG (base64) into the plugin folder and returns its path. */
export async function writeCheatSheetFile(base64: string): Promise<string> {
  const path = await pluginPath(CHEAT_SHEET_FILE);
  await RNFS.writeFile(path, base64, 'base64');
  return path;
}

/** Copies the PNG to EXPORT and returns its path there. */
export async function exportCheatSheetFile(base64: string): Promise<string> {
  return writeExportFile(CHEAT_SHEET_FILE, base64, 'base64', 'the cheat sheet');
}
