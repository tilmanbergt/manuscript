import RNFS from 'react-native-fs';
import {pluginPath} from './pluginFiles';
import {lastLines, TAG_LOG_KEEP_LINES, TAG_LOG_MAX_BYTES} from '../domain/tagStepLog';
import {logWarn} from '../utils/log';

/**
 * The tagging step log's file in the plugin folder (technical-design-mark-number-circles.md §10).
 * Lines come one by one (written at once) or several after a tag. Never throws: a failed write is
 * logged to the console and the action goes on.
 */
const FILE_NAME = 'tag-steps.jsonl';

export async function appendTagStepLines(lines: string[]): Promise<void> {
  if (lines.length === 0) {
    return;
  }
  try {
    await RNFS.appendFile(await pluginPath(FILE_NAME), lines.map(line => `${line}\n`).join(''), 'utf8');
  } catch (error) {
    logWarn('TagStepLog', 'lines not written', error);
  }
}

/** Cuts the file back to its newest lines once it is too big; called when an action starts. */
export async function trimTagStepLog(): Promise<void> {
  try {
    const path = await pluginPath(FILE_NAME);
    if (!(await RNFS.exists(path)) || Number((await RNFS.stat(path)).size) <= TAG_LOG_MAX_BYTES) {
      return;
    }
    const kept = lastLines(await RNFS.readFile(path, 'utf8'), TAG_LOG_KEEP_LINES);
    await RNFS.writeFile(path, `${kept.join('\n')}\n`, 'utf8');
  } catch (error) {
    logWarn('TagStepLog', 'not trimmed', error);
  }
}

/** The newest lines, for a diagnostic export; empty when there is no file. */
export async function readTagStepLines(count: number): Promise<string[]> {
  try {
    const path = await pluginPath(FILE_NAME);
    return (await RNFS.exists(path)) ? lastLines(await RNFS.readFile(path, 'utf8'), count) : [];
  } catch (error) {
    logWarn('TagStepLog', 'not read', error);
    return [];
  }
}
