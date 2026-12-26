import RNFS from 'react-native-fs';
import {FileUtils} from 'sn-plugin-lib';
import {logWarn} from '../utils/log';

/**
 * Reading and writing a linked text file where it lives (technical-design-source-link.md §5).
 *
 * A write goes through the host: the text is put in a temporary file in the plugin's own storage
 * and `FileUtils.copyFile` copies it to its place, in the folders the Supernote grants plugins
 * (host facts §1). It only counts as done when the file reads back with the new text.
 */

async function readsBack(path: string, text: string): Promise<boolean> {
  try {
    return (await RNFS.readFile(path, 'utf8')) === text;
  } catch {
    return false;
  }
}

/** The file's text, or null when it doesn't exist. */
export async function readTextFileIfExists(path: string): Promise<string | null> {
  return (await RNFS.exists(path)) ? RNFS.readFile(path, 'utf8') : null;
}

/** Writes `text` to `path` through the host's copy and checks it reads back. */
export async function writeTextFile(path: string, text: string): Promise<void> {
  const temporary = `${RNFS.DocumentDirectoryPath}/source-write-${Date.now()}.txt`;
  await RNFS.writeFile(temporary, text, 'utf8');
  try {
    let copied = false;
    try {
      copied = await FileUtils.copyFile(temporary, path);
    } catch (error) {
      logWarn('SourceFile', 'host copy failed', error);
    }
    if (!copied || !(await readsBack(path, text))) {
      throw new Error("Can't write to this folder.");
    }
  } finally {
    RNFS.unlink(temporary).catch(() => undefined);
  }
}

/** Saves `text` into EXPORT under `fileName` (when the file's own folder can't be written). */
export async function writeTextToExport(fileName: string, text: string): Promise<string> {
  const exportDir = await FileUtils.getExportPath();
  await FileUtils.makeDir(exportDir);
  const path = `${exportDir}/${fileName}`;
  await writeTextFile(path, text);
  return path;
}
