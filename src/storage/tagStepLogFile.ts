import RNFS from 'react-native-fs';
import {PluginManager} from 'sn-plugin-lib';
import {lastLines, TAG_LOG_KEEP_LINES, TAG_LOG_MAX_BYTES} from '../domain/tagStepLog';

/**
 * The tagging step log's file in the plugin folder (technical-design-mark-number-circles.md §10).
 * Every write is awaited, so a line is on disk before the call to NOTE it names. Never throws: a
 * failed write is logged to the console and the action goes on.
 */
const FILE_NAME = 'tag-steps.jsonl';

let knownPath: string | null = null;

async function logPath(): Promise<string> {
  if (!knownPath) {
    const dir = await PluginManager.getPluginDirPath();
    if (!dir) {
      throw new Error('Could not find the plugin folder.');
    }
    knownPath = `${dir}/${FILE_NAME}`;
  }
  return knownPath;
}

export async function appendTagStepLine(line: string): Promise<void> {
  try {
    await RNFS.appendFile(await logPath(), `${line}\n`, 'utf8');
  } catch (error) {
    console.warn('[TagStepLog] line not written', String(error));
  }
}

/** Cuts the file back to its newest lines once it is too big; called when an action starts. */
export async function trimTagStepLog(): Promise<void> {
  try {
    const path = await logPath();
    if (!(await RNFS.exists(path)) || Number((await RNFS.stat(path)).size) <= TAG_LOG_MAX_BYTES) {
      return;
    }
    const kept = lastLines(await RNFS.readFile(path, 'utf8'), TAG_LOG_KEEP_LINES);
    await RNFS.writeFile(path, `${kept.join('\n')}\n`, 'utf8');
  } catch (error) {
    console.warn('[TagStepLog] not trimmed', String(error));
  }
}

/** The newest lines, for a diagnostic export; empty when there is no file. */
export async function readTagStepLines(count: number): Promise<string[]> {
  try {
    const path = await logPath();
    return (await RNFS.exists(path)) ? lastLines(await RNFS.readFile(path, 'utf8'), count) : [];
  } catch (error) {
    console.warn('[TagStepLog] not read', String(error));
    return [];
  }
}
