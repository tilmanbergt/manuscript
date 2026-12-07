/**
 * The fonts Settings → Layout offers for text (technical-design-fonts-layout.md §3.3), in order:
 * Andika (recommended, bundled, installed on request), the user's fonts in `MyStyle/fonts`, the
 * system font, and the fonts Ratta ships that the plugin knows of. Plugins may not list Ratta's
 * folder (host facts §4), so a built-in font is known only from a copy in `MyStyle/Manuscript/fonts`
 * or from a textbox in the open note that uses it. A font the plugin can't measure is listed but
 * can't be chosen: marks on its text would all be ignored. Its caption says why and what helps,
 * so the meaning never rests on grey alone. Pure.
 */
import {fontFileName, NOTE_SYSTEM_FONT_PATH, PLUGIN_FONT_DIR_LABEL, USER_FONT_DIR} from './fontPaths';

/** The NOTE app's own fonts; plugins can't open or list them (host facts §4). */
export const DEVICE_FONT_DIR = '/storage/emulated/0/.data/fonts';
/** The bundled Andika's file name, in `MyStyle/fonts` once installed. */
export const ANDIKA_FILE = 'Andika-Regular.ttf';
export const ANDIKA_PATH = `${USER_FONT_DIR}/${ANDIKA_FILE}`;

export type FontSource = 'recommended' | 'user' | 'system' | 'device';

export type FontChoice = {
  /** What textboxes get: the path NOTE draws with. */
  path: string;
  name: string;
  source: FontSource;
  /** False only for Andika before Install. */
  installed: boolean;
  /** A built-in font with a copy in `MyStyle/Manuscript/fonts`. */
  hasCopy: boolean;
  /** A textbox of the open note uses it. */
  inNote: boolean;
  /** Whether the plugin can load it; null while not checked yet. */
  measurable: boolean | null;
};

export function isFontFileName(name: string): boolean {
  return /\.(ttf|otf)$/i.test(name);
}

/** "Lato-Regular.ttf" → "Lato Regular". */
export function fontDisplayName(fileName: string): string {
  return fileName
    .replace(/\.(ttf|otf)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
}

export function fontChoices(input: {
  /** File names in `MyStyle/fonts`. */
  userFiles: string[];
  /** File names in `MyStyle/Manuscript/fonts`. */
  copyFiles: string[];
  /** Font paths of the open note's textboxes. */
  noteFonts: string[];
  /** The setting, so a chosen font missing from the folders still shows. */
  chosen: string;
}): FontChoice[] {
  const userFiles = input.userFiles.filter(isFontFileName);
  const copyFiles = input.copyFiles.filter(isFontFileName);
  const noteFonts = new Set(input.noteFonts.filter(path => path.startsWith('/')));
  const choice = (path: string, name: string, source: FontSource, extra: Partial<FontChoice> = {}): FontChoice => ({
    path,
    name,
    source,
    installed: true,
    hasCopy: false,
    inNote: noteFonts.has(path),
    measurable: null,
    ...extra,
  });
  const byName = (a: FontChoice, b: FontChoice) => a.name.localeCompare(b.name);

  const andika = choice(ANDIKA_PATH, 'Andika', 'recommended', {installed: userFiles.includes(ANDIKA_FILE)});
  const user = userFiles
    .filter(name => name !== ANDIKA_FILE)
    .map(name => choice(`${USER_FONT_DIR}/${name}`, fontDisplayName(name), 'user'))
    .sort(byName);
  const system = choice(NOTE_SYSTEM_FONT_PATH, 'System font', 'system');

  // A copy named like one of the user's fonts (an older Andika, say) isn't a built-in font.
  const copies = new Set(copyFiles.filter(name => name !== ANDIKA_FILE && !userFiles.includes(name)));
  const deviceNames = new Set([
    ...copies,
    ...[...noteFonts].filter(path => path.startsWith(`${DEVICE_FONT_DIR}/`)).map(fontFileName),
  ]);
  const device = [...deviceNames]
    .map(name => choice(`${DEVICE_FONT_DIR}/${name}`, fontDisplayName(name), 'device', {hasCopy: copies.has(name)}))
    .sort((a, b) => Number(b.hasCopy) - Number(a.hasCopy) || byName(a, b));

  const listed = [andika, ...user, system, ...device];
  // A note font or the chosen font in a place the lists don't cover: listed by its own path.
  const known = new Set(listed.map(item => item.path));
  const extra = [...noteFonts, input.chosen]
    .filter(path => path && !known.has(path))
    .filter((path, index, all) => all.indexOf(path) === index)
    .map(path =>
      choice(path, fontDisplayName(fontFileName(path)), path.startsWith(`${USER_FONT_DIR}/`) ? 'user' : 'device', {
        hasCopy: copies.has(fontFileName(path)),
      }),
    );
  return [...listed, ...extra];
}

/** Whether a font can be chosen: installed and known to load. */
export function isUsable(choice: FontChoice): boolean {
  return choice.installed && choice.measurable === true;
}

const CANT_READ_FILE = "can't be used: the plugin couldn't read this file.";

/** The line under a font's name: what it is, and for one that can't be used, why and what helps. */
export function fontCaption(choice: FontChoice): string {
  const base =
    choice.source === 'recommended'
      ? 'recommended · more room for marks'
      : choice.source === 'user'
      ? 'your font'
      : choice.source === 'system'
      ? 'NOTE’s standard font'
      : choice.inNote
      ? 'built in, used in this note'
      : 'built in';
  if (!choice.installed) {
    return base;
  }
  if (choice.measurable === null) {
    return `${base} · checking…`;
  }
  if (choice.measurable) {
    return choice.source === 'device' ? `${base} · measured from your copy` : base;
  }
  if (choice.source === 'device' && !choice.hasCopy) {
    return `${base} · can't be used: the plugin can't read built-in fonts. Put a copy of its file in ${PLUGIN_FONT_DIR_LABEL} to use it.`;
  }
  return `${base} · ${choice.source === 'device' ? "can't be used: the plugin couldn't read your copy." : CANT_READ_FILE}`;
}

/** One line under the list when the chosen font can't be measured, or null. */
export function chosenFontWarning(choices: FontChoice[], chosen: string): string | null {
  const font = choices.find(item => item.path === chosen);
  if (font && !font.installed) {
    return `Text uses ${font.name}, which isn't in MyStyle/fonts: install it, or choose another font.`;
  }
  if (!font || font.measurable !== false) {
    return null;
  }
  const help = font.source === 'device' ? `, or put a copy of its file in ${PLUGIN_FONT_DIR_LABEL}` : '';
  return `Text uses ${font.name}, which can't be measured: marks on it would be ignored. Choose another font${help}.`;
}

/** The status after Install Andika; 'copied' and 'same' choose it for text. */
export function installMessage(outcome: 'copied' | 'same' | 'different' | 'failed'): string {
  switch (outcome) {
    case 'copied':
      return 'Andika installed and chosen for text. Existing pages change with Clean up layout.';
    case 'same':
      return 'Andika was already installed; it is chosen for text now.';
    case 'different':
      return `A different ${ANDIKA_FILE} is already in MyStyle/fonts - left as it is.`;
    default:
      return 'Andika could not be installed. Nothing was changed.';
  }
}
