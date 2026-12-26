/**
 * What the Font section of Settings → Layout reads and does (technical-design-fonts-layout.md §3.3,
 * §3.4): the font folders and the open note's fonts, whether each font loads (checked one by one,
 * remembered for the session), and Install Andika.
 */
import {fileName} from '../domain/devicePath';
import {ANDIKA_FILE} from '../domain/fontChoices';
import {buildFontFallbackPaths, isDefaultTypefaceStatus, PLUGIN_FONT_DIR, USER_FONT_DIR} from '../domain/fontPaths';
import {TEXT_TYPE_NORMAL} from '../domain/textboxModel';
import {copyFontFile, listFontFiles, type FontFileEntry} from '../storage/fontFiles';
import {resolveBundledAsset} from '../supernote/bundledAsset';
import {readNoteInfo, readPageElements} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {probeFontFile} from '../supernote/textboxMetrics';
import {cachedOutline} from './manuscriptCache';
import {logInfo, logWarn} from '../utils/log';

// Metro bundles these as assets: the build puts them into raw/ next to the bundle, where the
// plugin can read them (host facts §1). OFL.txt is the font's license, which travels with it.
const ANDIKA_ASSET: number = require('../../assets/fonts/Andika-Regular.ttf');
require('../../assets/fonts/OFL.txt');

export type FontLists = {
  userFiles: FontFileEntry[];
  copyFiles: FontFileEntry[];
  noteFonts: string[];
};

async function folder(dir: string): Promise<FontFileEntry[]> {
  const listing = await listFontFiles(dir);
  if (!listing.ok) {
    logWarn('FontChoices', 'folder not listed', dir, listing.error);
    return [];
  }
  return listing.files;
}

/**
 * The open note's fonts: from the Outline's scan when it is cached, else from the current page.
 * Empty when no note can be read.
 */
async function noteFonts(): Promise<string[]> {
  try {
    const {notePath, pageCount, currentPage} = await readNoteInfo();
    const scanned = cachedOutline(notePath, pageCount);
    if (scanned) {
      return [...new Set(scanned.items.map(item => item.fontPath).filter((path): path is string => !!path))];
    }
    const elements = await readPageElements(notePath, currentPage, 'Could not read this page.');
    try {
      return [
        ...new Set(
          elements
            .filter(element => element.type === TEXT_TYPE_NORMAL)
            .map(element => element.textBox?.fontPath)
            .filter((path): path is string => !!path),
        ),
      ];
    } finally {
      await recycleElements(elements);
    }
  } catch (error) {
    logWarn('FontChoices', 'note fonts not read', error);
    return [];
  }
}

export async function loadFontLists(): Promise<FontLists> {
  return {userFiles: await folder(USER_FONT_DIR), copyFiles: await folder(PLUGIN_FONT_DIR), noteFonts: await noteFonts()};
}

/** Results by path and the file that was loaded (size and date), so a new copy is checked again. */
const checked = new Map<string, boolean>();

function checkKey(path: string, lists: FontLists): string {
  const name = fileName(path);
  const file = (path.startsWith(`${USER_FONT_DIR}/`) ? lists.userFiles : lists.copyFiles).find(entry => entry.name === name);
  return file ? `${path}|${file.size}|${file.mtime}` : `${path}|-`;
}

/**
 * Whether the plugin can load a font for measuring: the path as textboxes carry it, with its
 * readable copies (`buildFontFallbackPaths`), as every measurement does. Loading one can take over
 * a second (host facts §4), so the section checks one font at a time.
 */
export async function isFontMeasurable(path: string, lists: FontLists): Promise<boolean> {
  const key = checkKey(path, lists);
  const known = checked.get(key);
  if (known !== undefined) {
    return known;
  }
  const probe = await probeFontFile(path, buildFontFallbackPaths(path));
  const loads = typeof probe?.typefaceStatus === 'string' && !isDefaultTypefaceStatus(probe.typefaceStatus);
  if (!loads) {
    logInfo('FontChoices', 'font not measurable', path, probe?.typefaceStatus ?? 'no answer');
  }
  checked.set(key, loads);
  return loads;
}

export type InstallOutcome = 'copied' | 'same' | 'different' | 'failed';

/**
 * Install Andika (technical-design-fonts-layout.md §3.4): the bundled file copied into
 * `MyStyle/fonts`, never over a file of that name. 'same': it was there already.
 */
export async function installAndika(): Promise<InstallOutcome> {
  const {path: source} = resolveBundledAsset(ANDIKA_ASSET);
  if (!source) {
    logWarn('FontChoices', 'bundled Andika has no file path');
    return 'failed';
  }
  const result = await copyFontFile(source, USER_FONT_DIR, ANDIKA_FILE);
  logInfo('FontChoices', 'install Andika', result.outcome, result.attempts.join(' | '));
  return result.outcome;
}
