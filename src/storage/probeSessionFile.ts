import RNFS from 'react-native-fs';
import {PluginManager} from 'sn-plugin-lib';
import {lastLines} from '../domain/tagStepLog';

/**
 * The ink probe's start log in the plugin folder (technical-design-ink-timing-probe.md §12): one
 * line per plugin start and per life event, so the diagnostic shows when the plugin ran across
 * restarts. Written only while the pen timeline is recorded. Never throws.
 */
const FILE_NAME = 'probe-sessions.jsonl';
const KEEP_LINES = 400;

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

export async function appendProbeSessionLine(line: Record<string, unknown>): Promise<void> {
  try {
    await RNFS.appendFile(await logPath(), `${JSON.stringify(line)}\n`, 'utf8');
  } catch (error) {
    console.warn('[ProbeSessions] line not written', String(error));
  }
}

/** Cuts the file back to its newest lines; called once per plugin start. */
export async function trimProbeSessionLog(): Promise<void> {
  try {
    const path = await logPath();
    if (!(await RNFS.exists(path))) {
      return;
    }
    const lines = lastLines(await RNFS.readFile(path, 'utf8'), KEEP_LINES);
    await RNFS.writeFile(path, `${lines.join('\n')}\n`, 'utf8');
  } catch (error) {
    console.warn('[ProbeSessions] not trimmed', String(error));
  }
}

/** The newest lines, parsed; empty when there is no file. */
export async function readProbeSessionLines(count: number): Promise<unknown[]> {
  try {
    const path = await logPath();
    if (!(await RNFS.exists(path))) {
      return [];
    }
    return lastLines(await RNFS.readFile(path, 'utf8'), count).map(line => {
      try {
        return JSON.parse(line) as unknown;
      } catch {
        return line;
      }
    });
  } catch (error) {
    console.warn('[ProbeSessions] not read', String(error));
    return [];
  }
}
