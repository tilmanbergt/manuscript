import RNFS from 'react-native-fs';
import {FileUtils} from 'sn-plugin-lib';

/**
 * Font files on the device (technical-design-fonts-layout.md §3.3, §3.4): listing a font folder,
 * a file's size and date, and copying a bundled font into `MyStyle/fonts`.
 */

export type FontFileEntry = {name: string; size: number; mtime: number};

export type FolderListing = {ok: true; files: FontFileEntry[]} | {ok: false; error: string};

/** The `.ttf` and `.otf` files directly in a folder; an error instead of throwing. */
export async function listFontFiles(dir: string): Promise<FolderListing> {
  try {
    const entries = await RNFS.readDir(dir);
    const files = entries
      .filter(entry => entry.isFile() && /\.(ttf|otf)$/i.test(entry.name))
      .map(entry => ({
        name: entry.name,
        size: Number(entry.size) || 0,
        mtime: entry.mtime ? new Date(entry.mtime).getTime() : 0,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {ok: true, files};
  } catch (error) {
    return {ok: false, error: String(error)};
  }
}

/** A file's size, or null when it isn't there or can't be read. */
export async function fileSize(path: string): Promise<number | null> {
  try {
    if (!(await RNFS.exists(path))) {
      return null;
    }
    return Number((await RNFS.stat(path)).size) || 0;
  } catch {
    return null;
  }
}

export type FontCopyResult = {
  /** What happened: copied, already there (same size), or left alone (other file of that name). */
  outcome: 'copied' | 'same' | 'different' | 'failed';
  /** Which way wrote it, and what the other ways answered. */
  attempts: string[];
  targetSize: number | null;
};

/**
 * Copies a font file into a folder outside the plugin folder: the host's `FileUtils.copyFile`
 * first, a direct `RNFS.copyFile` second (the order of `sourceFile.ts` `writeTextFile`), done only
 * when the target's size equals the source's. An existing file of that name is never overwritten.
 */
export async function copyFontFile(source: string, targetDir: string, targetName: string): Promise<FontCopyResult> {
  const target = `${targetDir}/${targetName}`;
  const attempts: string[] = [];
  const sourceSize = await fileSize(source);
  if (sourceSize === null) {
    return {outcome: 'failed', attempts: [`source not readable: ${source}`], targetSize: null};
  }
  const existing = await fileSize(target);
  if (existing !== null) {
    return {outcome: existing === sourceSize ? 'same' : 'different', attempts, targetSize: existing};
  }
  if (!(await RNFS.exists(targetDir))) {
    attempts.push(`makeDir: ${await FileUtils.makeDir(targetDir).catch(error => String(error))}`);
  }
  try {
    const copied = await FileUtils.copyFile(source, target);
    attempts.push(`FileUtils.copyFile: ${copied}`);
  } catch (error) {
    attempts.push(`FileUtils.copyFile: ${String(error)}`);
  }
  if ((await fileSize(target)) !== sourceSize) {
    try {
      await RNFS.copyFile(source, target);
      attempts.push('RNFS.copyFile: done');
    } catch (error) {
      attempts.push(`RNFS.copyFile: ${String(error)}`);
    }
  }
  const targetSize = await fileSize(target);
  return {outcome: targetSize === sourceSize ? 'copied' : 'failed', attempts, targetSize};
}
