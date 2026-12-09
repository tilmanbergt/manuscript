import RNFS from 'react-native-fs';
import {FileUtils} from 'sn-plugin-lib';
import {joinPath} from '../domain/devicePath';

/** The device's EXPORT folder. */
export async function exportFolderPath(): Promise<string> {
  return FileUtils.getExportPath();
}

/**
 * Writes a file into EXPORT through a temporary file in the app's document folder (the host only
 * lets plugins copy into EXPORT); the temporary file goes either way. Returns the path in EXPORT;
 * throws "Could not copy {what} into EXPORT." when the copy fails.
 */
export async function writeExportFile(
  name: string,
  data: string,
  encoding: 'utf8' | 'base64',
  what: string,
): Promise<string> {
  const exportDir = await exportFolderPath();
  await FileUtils.makeDir(exportDir);
  const tempPath = joinPath(RNFS.DocumentDirectoryPath, name);
  const exportPath = joinPath(exportDir, name);
  await RNFS.writeFile(tempPath, data, encoding);
  const copied = await FileUtils.copyFile(tempPath, exportPath).finally(() => RNFS.unlink(tempPath).catch(() => undefined));
  if (!copied) {
    throw new Error(`Could not copy ${what} into EXPORT.`);
  }
  return exportPath;
}

/** Writes a JSON file into EXPORT. Used by Write Diagnostic Data (Settings → Diagnostics). */
export async function writeJsonExportFile(fileName: string, payload: unknown): Promise<string> {
  return writeExportFile(fileName, JSON.stringify(payload, null, 2), 'utf8', 'the JSON export');
}
