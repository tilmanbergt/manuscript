import {cloneRect} from './geometry';
import type {TextboxActionKind} from './textboxActionKinds';
import {DEFAULT_FONT_SIZE, type Rect, type TextElementData} from './textboxModel';

/**
 * The backup written before every change: the original textboxes as JSON in the plugin's own
 * folder.
 */

/** One original textbox in a backup. */
export type BackupText = {
  /** Set in an edit-mark backup, which can hold several pages. */
  page?: number;
  uuid: string;
  numInPage: number;
  layerNum: number;
  textContentFull: string;
  textRect: Rect;
  fontSize: number;
  fontPath: string | null;
  textAlign: number;
  textBold: number;
  textItalics: number;
  textFrameWidthType: number;
  textFrameStyle: number;
  textEditable: number;
};

/** Backup of a textbox action (split, join, clean, …). */
export type TextboxBackupPayload = {
  action: TextboxActionKind;
  createdAt: string;
  notePath: string;
  page: number;
  selectedCount: number;
  texts: BackupText[];
};

/** What a backup says of edits applied or dropped: how many, and which pen edits go (their ids). */
export type BackupMarks = {count: number; penEditIds: string[]};

export type PenEditBackup = {entries: unknown[]; strokes: unknown[]};

/** Backup of applying or dropping edit marks. */
export type EditMarkerBackupPayload = {
  action: 'edit-markers';
  createdAt: string;
  notePath: string;
  pages: number[];
  recognizedOperationCount: number;
  texts: BackupText[];
  /** The pen edits applied or dropped and their handwriting, so deleted snippets can be restored. */
  penEdits?: PenEditBackup;
};

/** A NOTE title taken over (technical-design-note-title-takeover.md §4.3): where it was and how it looked. */
export type BackupTitle = {page: number; rect: Rect; style: number};

/** Backup of any other change of the note: every textbox of the pages it changes. */
export type OutlineBackupPayload = {
  action: 'outline';
  createdAt: string;
  notePath: string;
  pages: number[];
  texts: BackupText[];
  /** The NOTE titles of others that the change takes over (they are deleted). */
  titles?: BackupTitle[];
};

export type BackupPayload = TextboxBackupPayload | EditMarkerBackupPayload | OutlineBackupPayload;

/** One original textbox as backed up. */
function backupText(element: TextElementData, page?: number): BackupText {
  return {
    ...(page !== undefined ? {page} : {}),
    uuid: element.uuid,
    numInPage: element.numInPage,
    layerNum: element.layerNum,
    textContentFull: element.textBox.textContentFull || '',
    textRect: cloneRect(element.textBox.textRect),
    fontSize: element.textBox.fontSize || DEFAULT_FONT_SIZE,
    fontPath: element.textBox.fontPath,
    textAlign: element.textBox.textAlign ?? 0,
    textBold: element.textBox.textBold ?? 0,
    textItalics: element.textBox.textItalics ?? 0,
    textFrameWidthType: element.textBox.textFrameWidthType ?? 0,
    textFrameStyle: element.textBox.textFrameStyle ?? 0,
    textEditable: element.textBox.textEditable ?? 0,
  };
}

/** The backup of an edit of the note: every textbox of its pages as it was. */
export function createNoteBackupPayload(
  notePath: string,
  pages: Array<{page: number; textboxes: TextElementData[]}>,
  {titles, marks, penEdits}: {titles: BackupTitle[]; marks?: BackupMarks; penEdits?: PenEditBackup},
): OutlineBackupPayload | EditMarkerBackupPayload {
  const saved = {
    createdAt: new Date().toISOString(),
    notePath,
    pages: pages.map(item => item.page),
    texts: pages.flatMap(item => item.textboxes.map(textbox => backupText(textbox, item.page))),
  };
  return marks
    ? {action: 'edit-markers', ...saved, recognizedOperationCount: marks.count, ...(penEdits ? {penEdits} : {})}
    : {action: 'outline', ...saved, ...(titles.length > 0 ? {titles} : {})};
}

export function createBackupPayload(
  action: TextboxActionKind,
  notePath: string,
  page: number,
  elements: TextElementData[],
): TextboxBackupPayload {
  return {
    action,
    createdAt: new Date().toISOString(),
    notePath,
    page,
    selectedCount: elements.length,
    texts: elements.map(element => backupText(element)),
  };
}
