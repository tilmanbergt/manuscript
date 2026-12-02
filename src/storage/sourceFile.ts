import RNFS from 'react-native-fs';
import {FileUtils} from 'sn-plugin-lib';

/**
 * Reading and writing a linked text file where it lives (technical-design-source-link.md §5).
 *
 * The host lets plugins copy files into EXPORT through `FileUtils.copyFile`; whether a plugin may
 * write into other user folders is a device question (host facts §1), so a write tries the host's
 * copy first and writing directly second, and only counts as done when the file reads back with
 * the new text.
 */

export type WriteMethod = 'host copy' | 'direct';

async function readsBack(path: string, text: string): Promise<boolean> {
  try {
    return (await RNFS.readFile(path, 'utf8')) === text;
  } catch {
    return false;
  }
}

function folderOf(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

/** The file's text, or null when it doesn't exist. */
export async function readTextFileIfExists(path: string): Promise<string | null> {
  return (await RNFS.exists(path)) ? RNFS.readFile(path, 'utf8') : null;
}

/** Writes `text` to `path` and checks it reads back; throws when no way worked. */
export async function writeTextFile(path: string, text: string): Promise<WriteMethod> {
  const temporary = `${RNFS.DocumentDirectoryPath}/source-write-${Date.now()}.txt`;
  await RNFS.writeFile(temporary, text, 'utf8');
  try {
    try {
      if ((await FileUtils.copyFile(temporary, path)) && (await readsBack(path, text))) {
        return 'host copy';
      }
    } catch (error) {
      console.warn('[SourceFile] host copy failed', String(error));
    }
    console.warn('[SourceFile] host copy did not write the file, writing directly', folderOf(path));
    try {
      await RNFS.writeFile(path, text, 'utf8');
      if (await readsBack(path, text)) {
        return 'direct';
      }
    } catch (error) {
      console.warn('[SourceFile] direct write failed', String(error));
    }
    throw new Error("Can't write to this folder.");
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
