import {PluginManager} from 'sn-plugin-lib';
import {joinPath} from '../domain/devicePath';

/**
 * The plugin's own folder (`PluginManager.getPluginDirPath()`), where it keeps backups, settings,
 * pen edits and its other files. Looked up once per session; a missing folder is an error, so no
 * file lands somewhere else.
 */

let known: string | null = null;

/** The plugin folder without a trailing `/`; throws "Could not find the plugin folder." */
export async function pluginFolder(): Promise<string> {
  if (known) {
    return known;
  }
  const dir = await PluginManager.getPluginDirPath();
  if (!dir) {
    throw new Error('Could not find the plugin folder.');
  }
  known = dir.replace(/\/+$/, '');
  return known;
}

/** A path inside the plugin folder, e.g. `pluginPath('pen-edits', 'index.json')`. */
export async function pluginPath(...segments: string[]): Promise<string> {
  return joinPath(await pluginFolder(), ...segments);
}
