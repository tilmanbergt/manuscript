/**
 * What the plugin remembers between sessions (technical-design-calmer-screens.md §3.9): the import
 * settings, the page layout (technical-design-settings-layout-files.md §1), the export scope and
 * rules, the edit-marker calibration, and how the Outline treats headings
 * (technical-design-outline-sections.md §8), and Import from URL's recent addresses and folder.
 * Stored as JSON in the plugin folder by storage/settingsFile.ts.
 *
 * Reading is field by field: a missing or invalid value takes its default, the rest of the file
 * still counts, and unknown keys are ignored. So a file from an older or newer version, or one
 * edited by hand, never resets everything. The page range of an export is not stored: it belongs
 * to one note.
 */
import {
  DEFAULT_EXPORT_CLASSIFICATION_CONFIG,
  type ExportClassificationConfig,
  type RoleRuleConfig,
  type StyleRequirement,
} from './exportConfig';
import type {ExportScope} from './exportClassification';
import {
  DEFAULT_TEXTBOX_IMPORT_SETTINGS,
  IMPORT_FOLDER,
  pathFromInboxRelative,
  type TextboxImportRoleStyle,
  type TextboxImportSettings,
} from './importSettings';
import {HEADING_LEVELS, type HeadingLevel} from './headingText';
import {DEFAULT_PAGE_LAYOUT, type PageLayout} from './pageLayout';
import {parseRecentUrls} from './recentUrls';
import {
  DEFAULT_TEXTBOX_MEASUREMENT_CALIBRATION,
  PREVIOUS_DEFAULT_WIDTH_ADJUSTMENTS,
  type TextboxMeasurementCalibration,
} from './textboxLayout';

export type ExportSettings = {
  scope: ExportScope;
  includeComments: boolean;
  rules: ExportClassificationConfig;
};

/** How the Outline treats headings. */
export type OutlineSettings = {
  /** The level of a textbox under a NOTE title without #s. */
  defaultHeadingLevel: HeadingLevel;
  /** Heading levels that get a NOTE title, so they show in the note's table of contents. */
  titleLevels: HeadingLevel[];
  /** NOTE title style per heading level: 1 black, 2 light grey, 3 dark grey, 4 shadow. */
  titleStyles: Record<HeadingLevel, number>;
  /** Clean up layout puts the titles right on every page of the note, not only on those it lays out. */
  cleanupTitles: boolean;
};

/** Import from URL (technical-design-import-from-url.md §1): the last addresses and folder. */
export type UrlImportSettings = {
  /** Newest first, at most five. */
  recentUrls: string[];
  /** Absolute path of the folder downloads are saved in. */
  targetFolder: string;
};

export type PluginSettings = {
  version: 3;
  import: TextboxImportSettings;
  layout: PageLayout;
  export: ExportSettings;
  markers: {calibration: TextboxMeasurementCalibration};
  outline: OutlineSettings;
  urlImport: UrlImportSettings;
  /** Getting started has been shown once on the first start (technical-design-release-readiness.md §5.2). */
  onboarding: {seen: boolean};
  /**
   * Settings → Diagnostics: the tagging step log (technical-design-mark-number-circles.md §10), on
   * unless switched off; kept in memory during a tag and written after it, or written before each
   * step when `tagStepsAtOnce` is on (for a crash: slower, off unless switched on).
   * `keepRawRecognition` stores the recognizer's answer as the host gave it with each reading, so
   * Write Diagnostic Data can show it with the text (off unless switched on).
   */
  diagnostics: {logTagSteps: boolean; tagStepsAtOnce: boolean; keepRawRecognition: boolean};
  /**
   * Settings → Export → Backups (technical-design-optional-backups.md): a backup of the
   * affected text before every change to a note, off unless switched on.
   */
  backup: {beforeChanges: boolean};
  /**
   * Files → Update linked files after every change (technical-design-bottom-strip.md §4): the text
   * files a note is linked to follow its text; on unless switched off, for all notes.
   */
  linkedFiles: {alsoUpdate: boolean};
  /** Settings → Advanced → Bluetooth keyboard: y and z as on a German keyboard; off unless switched on. */
  keyboard: {swapYAndZ: boolean};
  /**
   * Settings → Diagnostics → Calm tagging (technical-design-pen-up-record.md,
   * technical-design-drawn-numbers-and-index.md): fallbacks, on unless switched off.
   */
  experimental: ExperimentalSettings;
};

export type ExperimentalSettings = {
  /** The pen-up record: fast lasso read, Number first, the loss counter. */
  penUpRecord: boolean;
  markFromRecord: boolean;
  backgroundRecognition: boolean;
  /** Numbers as drawn lines, not text boxes (technical-design-drawn-numbers-and-index.md §3). */
  drawnNumbers: boolean;
  /** Handwriting in brackets `[ ]` becomes text (technical-design-bracket-text.md). */
  bracketText: boolean;
};

export const DEFAULT_OUTLINE_SETTINGS: OutlineSettings = {
  defaultHeadingLevel: 1,
  titleLevels: [1, 2],
  titleStyles: {1: 1, 2: 3, 3: 2},
  cleanupTitles: true,
};

export const DEFAULT_PLUGIN_SETTINGS: PluginSettings = {
  version: 3,
  import: DEFAULT_TEXTBOX_IMPORT_SETTINGS,
  layout: DEFAULT_PAGE_LAYOUT,
  export: {
    scope: 'currentPage',
    includeComments: false,
    rules: DEFAULT_EXPORT_CLASSIFICATION_CONFIG,
  },
  markers: {calibration: DEFAULT_TEXTBOX_MEASUREMENT_CALIBRATION},
  outline: DEFAULT_OUTLINE_SETTINGS,
  urlImport: {recentUrls: [], targetFolder: IMPORT_FOLDER},
  onboarding: {seen: false},
  diagnostics: {logTagSteps: true, tagStepsAtOnce: false, keepRawRecognition: false},
  backup: {beforeChanges: false},
  linkedFiles: {alsoUpdate: true},
  keyboard: {swapYAndZ: false},
  experimental: {penUpRecord: true, markFromRecord: true, backgroundRecognition: true, drawnNumbers: true, bracketText: true},
};

/** Calibration values beyond this are a mistake, not a correction. */
const MAX_CALIBRATION_PX = 200;
const MIN_FONT_SIZE = 8;
const MAX_FONT_SIZE = 200;
const MAX_MARGIN = 1000;

type Raw = Record<string, unknown>;

function asObject(value: unknown): Raw {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? Math.round(value)
    : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}

function roleStyle(value: unknown, fallback: TextboxImportRoleStyle): TextboxImportRoleStyle {
  const raw = asObject(value);
  return {
    fontSize: num(raw.fontSize, fallback.fontSize, MIN_FONT_SIZE, MAX_FONT_SIZE),
    bold: bool(raw.bold, fallback.bold),
  };
}

function parseImport(value: unknown): TextboxImportSettings {
  const raw = asObject(value);
  const d = DEFAULT_TEXTBOX_IMPORT_SETTINGS;
  const structure = asObject(raw.structure);
  // An older file stored the path relative to INBOX (`filename`); a file chosen in the former second
  // import folder (MyStyle) can't be read any more.
  const filePath =
    typeof raw.filePath === 'string'
      ? raw.filePath
      : typeof raw.filename === 'string' && raw.sourceFolder !== 'myStyle'
      ? pathFromInboxRelative(raw.filename)
      : d.filePath;
  return {
    filePath,
    linkToFile: bool(raw.linkToFile, d.linkToFile),
    fileTitleStyle: [1, 2, 3, 4].includes(raw.fileTitleStyle as number) ? (raw.fileTitleStyle as number) : d.fileTitleStyle,
    structure: {
      paragraphSeparator: oneOf(
        structure.paragraphSeparator,
        ['blankLine', 'line'] as const,
        d.structure.paragraphSeparator,
      ),
      paragraph: roleStyle(structure.paragraph, d.structure.paragraph),
      heading1: roleStyle(structure.heading1, d.structure.heading1),
      heading2: roleStyle(structure.heading2, d.structure.heading2),
      heading3: roleStyle(structure.heading3, d.structure.heading3),
      fontPath:
        typeof structure.fontPath === 'string' && structure.fontPath.startsWith('/')
          ? structure.fontPath
          : d.structure.fontPath,
    },
    insertMode: oneOf(raw.insertMode, ['auto', 'currentPage', 'afterCurrentPage'] as const, d.insertMode),
  };
}

/** The page layout; margins an older version kept with the import are not taken over. */
function parseLayout(value: unknown): PageLayout {
  const raw = asObject(value);
  const margins = asObject(raw.margins);
  const d = DEFAULT_PAGE_LAYOUT;
  return {
    margins: {
      left: num(margins.left, d.margins.left, 0, MAX_MARGIN),
      top: num(margins.top, d.margins.top, 0, MAX_MARGIN),
      right: num(margins.right, d.margins.right, 0, MAX_MARGIN),
      bottom: num(margins.bottom, d.margins.bottom, 0, MAX_MARGIN),
    },
    breakBefore: Array.isArray(raw.breakBefore)
      ? HEADING_LEVELS.filter(item => (raw.breakBefore as unknown[]).includes(item))
      : d.breakBefore,
    blockGap: num(raw.blockGap, d.blockGap, 0, MAX_MARGIN),
    headingGap: num(raw.headingGap, d.headingGap, 0, MAX_MARGIN),
  };
}

const REQUIREMENTS = ['any', 'yes', 'no'] as const;

function rule(value: unknown, fallback: RoleRuleConfig): RoleRuleConfig {
  const raw = asObject(value);
  const minFontSize = num(raw.minFontSize, fallback.minFontSize, 0, 1000);
  const maxFontSize = num(raw.maxFontSize, fallback.maxFontSize, 0, 1000);
  const sizes =
    minFontSize <= maxFontSize
      ? {minFontSize, maxFontSize}
      : {minFontSize: fallback.minFontSize, maxFontSize: fallback.maxFontSize};
  return {
    ...sizes,
    bold: oneOf<StyleRequirement>(raw.bold, REQUIREMENTS, fallback.bold),
    italic: oneOf<StyleRequirement>(raw.italic, REQUIREMENTS, fallback.italic),
    border: oneOf<StyleRequirement>(raw.border, REQUIREMENTS, fallback.border),
  };
}

function parseExport(value: unknown): ExportSettings {
  const raw = asObject(value);
  const rules = asObject(raw.rules);
  const d = DEFAULT_PLUGIN_SETTINGS.export;
  return {
    scope: oneOf(raw.scope, ['currentPage', 'wholeNote', 'pageRange'] as const, d.scope),
    includeComments: bool(raw.includeComments, d.includeComments),
    rules: withoutHeadingRule(
      {
        paragraph: rule(rules.paragraph, d.rules.paragraph),
        comment: rule(rules.comment, d.rules.comment),
        meta: rule(rules.meta, d.rules.meta),
      },
      rules.heading,
    ),
  };
}

/**
 * Rules stored when the export still found headings by size: large text then was a heading, now
 * it is a paragraph or a comment (headings are the heading rule's). Those two reach up to where
 * the old heading rule did, so no large text drops out of the export.
 */
function withoutHeadingRule(rules: ExportClassificationConfig, oldHeading: unknown): ExportClassificationConfig {
  const heading = asObject(oldHeading);
  if (!Number.isFinite(heading.maxFontSize)) {
    return rules;
  }
  const reach = (own: RoleRuleConfig) => ({...own, maxFontSize: Math.max(own.maxFontSize, Math.min(1000, heading.maxFontSize as number))});
  return {...rules, paragraph: reach(rules.paragraph), comment: reach(rules.comment)};
}

/**
 * A file from before a default changed that still holds that old default width adjustment gets the
 * current one: the old values made the plugin wrap lines elsewhere than NOTE, so marks in wrapped
 * paragraphs hit a word in another line. A value someone set themselves is kept.
 */
function parseCalibration(value: unknown, fileVersion: unknown): TextboxMeasurementCalibration {
  const raw = asObject(asObject(value).calibration);
  const d = DEFAULT_TEXTBOX_MEASUREMENT_CALIBRATION;
  const width = num(raw.widthAdjustment, d.widthAdjustment, -MAX_CALIBRATION_PX, MAX_CALIBRATION_PX);
  const version = typeof fileVersion === 'number' ? fileVersion : 0;
  const oldDefault = PREVIOUS_DEFAULT_WIDTH_ADJUSTMENTS.some(
    previous => width === previous.value && version < previous.replacedInVersion,
  );
  return {
    offsetX: num(raw.offsetX, d.offsetX, -MAX_CALIBRATION_PX, MAX_CALIBRATION_PX),
    offsetY: num(raw.offsetY, d.offsetY, -MAX_CALIBRATION_PX, MAX_CALIBRATION_PX),
    widthAdjustment: oldDefault ? d.widthAdjustment : width,
    subpixelText: raw.subpixelText === true,
  };
}

function parseOutline(value: unknown): OutlineSettings {
  const raw = asObject(value);
  const d = DEFAULT_OUTLINE_SETTINGS;
  const level = (item: unknown, fallback: HeadingLevel) => num(item, fallback, 1, 3) as HeadingLevel;
  const styles = asObject(raw.titleStyles);
  return {
    defaultHeadingLevel: level(raw.defaultHeadingLevel, d.defaultHeadingLevel),
    titleLevels: Array.isArray(raw.titleLevels)
      ? HEADING_LEVELS.filter(item => (raw.titleLevels as unknown[]).includes(item))
      : d.titleLevels,
    titleStyles: {
      1: num(styles[1], d.titleStyles[1], 1, 4),
      2: num(styles[2], d.titleStyles[2], 1, 4),
      3: num(styles[3], d.titleStyles[3], 1, 4),
    },
    cleanupTitles: raw.cleanupTitles !== false,
  };
}

function parseUrlImport(value: unknown): UrlImportSettings {
  const raw = asObject(value);
  const folder = typeof raw.targetFolder === 'string' ? raw.targetFolder.trim().replace(/\/+$/, '') : '';
  return {
    recentUrls: parseRecentUrls(raw.recentUrls),
    targetFolder: folder.startsWith('/') ? folder : IMPORT_FOLDER,
  };
}

/** The settings from the file's text; null or unreadable JSON gives the defaults. */
export function parseSettings(json: string | null): PluginSettings {
  let raw: Raw = {};
  if (json) {
    try {
      raw = asObject(JSON.parse(json));
    } catch {
      raw = {};
    }
  }
  return {
    version: 3,
    import: parseImport(raw.import),
    layout: parseLayout(raw.layout),
    export: parseExport(raw.export),
    markers: {calibration: parseCalibration(raw.markers, raw.version)},
    outline: parseOutline(raw.outline),
    urlImport: parseUrlImport(raw.urlImport),
    onboarding: {seen: asObject(raw.onboarding).seen === true},
    diagnostics: {
      logTagSteps: asObject(raw.diagnostics).logTagSteps !== false,
      tagStepsAtOnce: asObject(raw.diagnostics).tagStepsAtOnce === true,
      keepRawRecognition: asObject(raw.diagnostics).keepRawRecognition === true,
    },
    backup: {beforeChanges: asObject(raw.backup).beforeChanges === true},
    linkedFiles: {alsoUpdate: bool(asObject(raw.linkedFiles).alsoUpdate, true)},
    keyboard: {swapYAndZ: bool(asObject(raw.keyboard).swapYAndZ, false)},
    experimental: {
      penUpRecord: asObject(raw.experimental).penUpRecord !== false,
      markFromRecord: asObject(raw.experimental).markFromRecord !== false,
      backgroundRecognition: asObject(raw.experimental).backgroundRecognition !== false,
      drawnNumbers: asObject(raw.experimental).drawnNumbers !== false,
      bracketText: asObject(raw.experimental).bracketText !== false,
    },
  };
}

export function serializeSettings(settings: PluginSettings): string {
  return JSON.stringify(settings, null, 2);
}
