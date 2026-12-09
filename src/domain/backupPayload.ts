import {cloneRect} from './geometry';
import type {EditMarkerApplyPlan} from './markerTypes';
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

/** Backup of applying edit markers. */
export type EditMarkerBackupPayload = {
  action: 'edit-markers';
  createdAt: string;
  notePath: string;
  pages: number[];
  recognizedOperationCount: number;
  texts: BackupText[];
  /** The applied pen edits and their handwriting, so deleted snippets can be restored. */
  penEdits?: {entries: unknown[]; strokes: unknown[]};
};

/** A NOTE title taken over (technical-design-note-title-takeover.md §4.3): where it was and how it looked. */
export type BackupTitle = {page: number; rect: Rect; style: number};

/** Backup of applying the Outline's planned changes: every textbox of the pages rebuilt. */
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

export function createOutlineBackupPayload(
  notePath: string,
  pages: Array<{page: number; textboxes: TextElementData[]}>,
  titles: BackupTitle[] = [],
): OutlineBackupPayload {
  return {
    action: 'outline',
    createdAt: new Date().toISOString(),
    notePath,
    pages: pages.map(item => item.page),
    texts: pages.flatMap(item => item.textboxes.map(textbox => backupText(textbox, item.page))),
    ...(titles.length > 0 ? {titles} : {}),
  };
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

/** One backup for applying edit marks on one or more pages (technical-design-manuscript.md §4.5). */
export function createEditMarkerBackupPayload(plans: EditMarkerApplyPlan[]): EditMarkerBackupPayload {
  return {
    action: 'edit-markers',
    createdAt: new Date().toISOString(),
    notePath: plans[0]?.notePath ?? '',
    pages: plans.map(plan => plan.page),
    recognizedOperationCount: plans.reduce((sum, plan) => sum + plan.operations.length, 0),
    texts: plans.flatMap(plan =>
      plan.textMutations.map(text => ({
        page: plan.page,
        uuid: text.uuid,
        numInPage: text.numInPage,
        layerNum: text.layerNum,
        textContentFull: text.originalText,
        textRect: cloneRect(text.textRect),
        fontSize: text.fontSize,
        fontPath: text.fontPath,
        textAlign: text.textAlign,
        textBold: text.textBold,
        textItalics: text.textItalics,
        textFrameWidthType: text.textFrameWidthType,
        textFrameStyle: text.textFrameStyle,
        textEditable: text.textEditable,
      })),
    ),
  };
}
