import {folderOf} from './devicePath';
import {NOTE_SYSTEM_FONT_PATH} from './fontPaths';
import {headingLevelOf} from './headingText';
import type {SourceLines} from './sourceBlocks';
import type {TextboxData} from './textboxModel';

/**
 * Settings of the text import: the chosen file, where paragraphs end, the styles of paragraphs and
 * headings, insert mode, whether the import is linked to its file, and their defaults. Every
 * import makes one textbox per block of the file (`sourceBlocks.ts`). The styles are also what the Outline's level changes and Clean up layout give a block,
 * one text font for every level (`styleForLevel`, technical-design-fonts-layout.md §3.2); the
 * margins are the page layout's (`domain/pageLayout.ts`).
 *
 * A text file can come from any folder on the device (technical-design-source-link.md §3). It is
 * chosen with the Supernote file selector, which opens in the folder of the last file, else INBOX;
 * `filePath` is the absolute path. An empty `filePath` means no file is chosen yet.
 */

/** Paragraphs: "Blank line between" (`blankLine`) or "Each line" (`line`). */
export type TextboxImportParagraphSeparator =
  | 'blankLine'
  | 'line';

export type TextboxImportRoleStyle = {
  fontSize: number;
  bold: boolean;
};

export type TextboxImportStructureSettings = {
  paragraphSeparator: TextboxImportParagraphSeparator;
  paragraph: TextboxImportRoleStyle;
  heading1: TextboxImportRoleStyle;
  heading2: TextboxImportRoleStyle;
  heading3: TextboxImportRoleStyle;
  /** The text font, one for paragraphs, headings and file titles: the path NOTE draws with. */
  fontPath: string;
};

export type TextboxImportInsertMode =
  | 'auto'
  | 'currentPage'
  | 'afterCurrentPage';

export type TextboxImportSettings = {
  /** Absolute path of the text file; '' = no file chosen. */
  filePath: string;
  /** Link the textboxes to the file, so changes can be written back (technical-design-source-link.md §3). */
  linkToFile: boolean;
  /**
   * The NOTE title style over a linked file's name (technical-design-linked-files.md §1.5):
   * 1 black, 2 light grey, 3 dark grey, 4 shadow.
   */
  fileTitleStyle: number;
  structure: TextboxImportStructureSettings;
  insertMode: TextboxImportInsertMode;
};

export const DEFAULT_TEXTBOX_IMPORT_SETTINGS: TextboxImportSettings = {
  filePath: '',
  linkToFile: true,
  fileTitleStyle: 1,
  structure: {
    paragraphSeparator: 'blankLine',
    paragraph: {
      fontSize: 36,
      bold: false,
    },
    heading1: {
      fontSize: 52,
      bold: true,
    },
    heading2: {
      fontSize: 46,
      bold: true,
    },
    heading3: {
      fontSize: 40,
      bold: true,
    },
    fontPath: NOTE_SYSTEM_FONT_PATH,
  },
  insertMode: 'auto',
};

export const IMPORT_FOLDER = '/storage/emulated/0/INBOX';

export function resolveTextboxImportPath(settings: TextboxImportSettings): string {
  const path = settings.filePath.trim();
  if (!path) {
    throw new Error('Choose a text file first.');
  }
  return path;
}

/** Whether the import is linked to its file. */
export function isLinkedImport(settings: TextboxImportSettings): boolean {
  return settings.linkToFile;
}

/** The reader's paragraph mode for the settings' "Paragraphs" choice (`parseSourceBlocks`). */
export function sourceLinesOf(structure: TextboxImportStructureSettings): SourceLines {
  return structure.paragraphSeparator === 'line' ? 'each' : 'blank';
}

/**
 * A path the file selector returned, cleaned up, or null when it is not a .txt file (the selector
 * is limited to .txt, this checks it anyway).
 */
export function chosenTextFilePath(path: string): string | null {
  const clean = path.trim().replace(/\/{2,}/g, '/');
  if (!clean.startsWith('/') || clean.split('/').includes('..') || !/[^/]\.txt$/i.test(clean)) {
    return null;
  }
  return clean;
}

/** The folder the file selector opens in: the last file's folder, else INBOX. */
export function importStartFolder(filePath: string): string {
  return folderOf(filePath) || IMPORT_FOLDER;
}

/** The import setting's path from an older settings file, where it was relative to INBOX. */
export function pathFromInboxRelative(filename: string): string {
  const relative = filename.trim().replace(/^\/+/, '');
  return relative ? `${IMPORT_FOLDER}/${relative}` : '';
}

export type HeadingStyleKey = 'heading1' | 'heading2' | 'heading3';
export type StyleKey = 'paragraph' | HeadingStyleKey;

export function withStyleFontSize(settings: TextboxImportSettings, key: StyleKey, fontSize: number): TextboxImportSettings {
  return {...settings, structure: {...settings.structure, [key]: {...settings.structure[key], fontSize}}};
}

export function headingsAreBold(settings: TextboxImportSettings): boolean {
  const {heading1, heading2, heading3} = settings.structure;
  return heading1.bold && heading2.bold && heading3.bold;
}

export function withHeadingsBold(settings: TextboxImportSettings, bold: boolean): TextboxImportSettings {
  const {structure} = settings;
  return {
    ...settings,
    structure: {
      ...structure,
      heading1: {...structure.heading1, bold},
      heading2: {...structure.heading2, bold},
      heading3: {...structure.heading3, bold},
    },
  };
}

/** A block's whole style: its level's size and weight, the text font. */
export type LevelStyle = TextboxImportRoleStyle & {fontPath: string};

/** The styles of Settings → Layout a textbox can get: the paragraph's, each heading level's, the text font. */
export type LevelStyles = Pick<TextboxImportStructureSettings, 'paragraph' | 'heading1' | 'heading2' | 'heading3' | 'fontPath'>;

/**
 * The style of a level, the one place it is looked up (import, Outline, Clean up, new textboxes):
 * `#` to `###` their heading styles (deeper levels take `###`), 0 the paragraph style; the text
 * font for all.
 */
export function styleForLevel(structure: LevelStyles, level: number): LevelStyle {
  const role =
    level === 1
      ? structure.heading1
      : level === 2
      ? structure.heading2
      : level >= 3
      ? structure.heading3
      : structure.paragraph;
  return {fontSize: role.fontSize, bold: role.bold, fontPath: structure.fontPath};
}

/** The look of a textbox the plugin makes, without its place. */
export type NewTextboxStyle = Omit<TextboxData, 'textRect' | 'textContentFull'>;

/**
 * The style of a textbox the plugin inserts (a new paragraph, the part after a paragraph break):
 * the style of the level its own text asks for (`#` to `###` at its start, else a paragraph),
 * never the look of the textbox next to it; plain otherwise (no italics, no frame, left aligned).
 */
export function newTextboxStyle(styles: LevelStyles, text: string): NewTextboxStyle {
  const style = styleForLevel(styles, headingLevelOf(text));
  return {
    fontSize: style.fontSize,
    fontPath: style.fontPath || NOTE_SYSTEM_FONT_PATH,
    textAlign: 0,
    textBold: style.bold ? 1 : 0,
    textItalics: 0,
    textFrameWidthType: 0,
    textFrameStyle: 0,
    textEditable: 0,
  };
}

export function withTextFont(settings: TextboxImportSettings, fontPath: string): TextboxImportSettings {
  return {...settings, structure: {...settings.structure, fontPath}};
}

/** The styles reset by "Reset to defaults" in Settings → Layout, the text font included. */
export function withDefaultStyles(settings: TextboxImportSettings): TextboxImportSettings {
  const d = DEFAULT_TEXTBOX_IMPORT_SETTINGS;
  return {
    ...settings,
    structure: {
      ...settings.structure,
      paragraph: d.structure.paragraph,
      heading1: d.structure.heading1,
      heading2: d.structure.heading2,
      heading3: d.structure.heading3,
      fontPath: d.structure.fontPath,
    },
  };
}
