import {appendFontWarning} from '../domain/fontPaths';
import type {Element, Rect, TextBox} from 'sn-plugin-lib';
import {createBackupPayload} from '../domain/backupPayload';
import {cloneRect, rectWidth} from '../domain/geometry';
import {DEFAULT_TEXTBOX_MEASUREMENT_CALIBRATION} from '../domain/textboxLayout';
import {DEFAULT_FONT_SIZE} from '../domain/textboxModel';
import {actionRefusal, type TextboxActionKind} from '../domain/textboxActionKinds';
import {
  buildActionPreview,
  buildTextInsert,
  ensureLayoutFitsPage,
  ensureNoCollision,
  isNormalTextElement,
  sortTextElements,
  type PreparedTextInsert,
  type TextboxActionPreview,
} from '../domain/textboxEditPlan';
import {backupBeforeChange} from '../storage/backupFile';
import {deleteLassoElements, getLassoElements, getPageContext, hideLassoBox, insertTextboxElement, modifySelectedTextbox} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {
  estimateTextboxHeight as estimateSharedTextboxHeight,
  getFontWarning,
  resetFontWarnings,
} from '../supernote/textboxMetrics';

/**
 * The direct textbox actions of the lasso panel: split, split paragraphs, join, clean
 * spaces and remove line breaks. Each flow reads the page, builds the preview,
 * and on confirmation writes the backup and changes the note. What changes is planned in
 * `src/domain/textboxEditPlan.ts` and `src/domain/textSplitting.ts`.
 *
 * Textbox sizing and reading-order logic come from the shared helpers so that textbox tools and
 * edit markers stay consistent.
 */

export type TextboxActionResult = {
  message: string;
  /** Null while backups are off (Settings). */
  backupPath: string | null;
  insertedCount: number;
  selectedCount: number;
};

export type TextboxActionProgressUpdate = {
  message: string;
};

type TextElement = Element & {
  textBox: TextBox;
};
type TextboxActionExecutionOptions = {
  onProgress?: (update: TextboxActionProgressUpdate) => void;
};
const TEXTBOX_GAP = 16;

function reportTextboxActionProgress(
  options: TextboxActionExecutionOptions | undefined,
  message: string,
): void {
  options?.onProgress?.({message});
}

async function estimateTextBoxHeightForInsert(
  text: string,
  width: number,
  fontSize: number,
  fontPath?: string,
): Promise<number> {
  return estimateSharedTextboxHeight(
    text,
    width,
    fontSize,
    fontPath,
    DEFAULT_TEXTBOX_MEASUREMENT_CALIBRATION,
  );
}

/** The joined textbox: the topmost one's place and width, as high as the joined text needs. */
async function buildJoinInsert(sorted: TextElement[], joinedText: string): Promise<PreparedTextInsert> {
  const topmost = sorted[0].textBox;
  const baseRect = cloneRect(topmost.textRect);
  const height = await estimateTextBoxHeightForInsert(
    joinedText,
    rectWidth(baseRect),
    topmost.fontSize || DEFAULT_FONT_SIZE,
    topmost.fontPath || undefined,
  );
  return buildTextInsert(topmost, joinedText, {...baseRect, bottom: baseRect.top + height});
}

/** One textbox per part, stacked where the source textbox was, each as high as its text needs. */
async function buildStackedInserts(element: TextElement, parts: string[]): Promise<PreparedTextInsert[]> {
  const sourceTextBox = element.textBox;
  const sourceRect = cloneRect(sourceTextBox.textRect);
  const width = rectWidth(sourceRect);
  const fontSize = sourceTextBox.fontSize || DEFAULT_FONT_SIZE;
  const inserts: PreparedTextInsert[] = [];
  let top = sourceRect.top;
  for (const part of parts) {
    const height = await estimateTextBoxHeightForInsert(part, width, fontSize, sourceTextBox.fontPath || undefined);
    const rect: Rect = {left: sourceRect.left, top, right: sourceRect.right, bottom: top + height};
    inserts.push(buildTextInsert(sourceTextBox, part, rect));
    top = rect.bottom + TEXTBOX_GAP;
  }
  return inserts;
}

async function insertTextBoxes(
  inserts: PreparedTextInsert[],
  options?: TextboxActionExecutionOptions,
): Promise<void> {
  for (let index = 0; index < inserts.length; index += 1) {
    const insert = inserts[index];
    await insertTextboxElement(insert);
    reportTextboxActionProgress(options, `Created ${index + 1} out of ${inserts.length} textboxes.`);
  }
}

/** Reads the lasso selection once and builds every action's preview for it. */
export async function getTextboxActionPreview(): Promise<TextboxActionPreview> {
  let lassoElements: Element[] = [];
  try {
    lassoElements = await getLassoElements();
    return buildActionPreview(lassoElements);
  } finally {
    await recycleElements(lassoElements);
  }
}

/**
 * Runs a textbox action and appends a warning to its message when a textbox font couldn't be read,
 * because then the new textboxes were sized with a standard font (`src/domain/fontPaths.ts`).
 */
export async function performTextboxAction(
  action: TextboxActionKind,
  options?: TextboxActionExecutionOptions,
): Promise<TextboxActionResult> {
  resetFontWarnings();
  const result = await runTextboxAction(action, options);
  return {...result, message: appendFontWarning(result.message, getFontWarning())};
}

/**
 * Runs one action on the lasso selection. The selection is read once and the action's result is
 * the preview's (`buildActionPreview`), so the toolbar action refuses with the reason the lasso
 * screen shows greyed, and does what that screen shows.
 */
async function runTextboxAction(
  action: TextboxActionKind,
  options?: TextboxActionExecutionOptions,
): Promise<TextboxActionResult> {
  let lassoElements: Element[] = [];
  let pageElements: Element[] = [];

  try {
    reportTextboxActionProgress(options, 'Checking selection...');
    const context = await getPageContext();
    lassoElements = context.lassoElements;
    pageElements = context.pageElements;

    const preview = buildActionPreview(lassoElements);
    const reason = preview.reasons[action];
    const after = preview.afterBlocksByAction[action];
    if (reason || !after) {
      throw new Error(actionRefusal(action, reason ?? 'not possible for this selection'));
    }
    const textElements = sortTextElements(lassoElements.filter(isNormalTextElement)) as TextElement[];

    const {backupPath} = await backupBeforeChange(
      () => createBackupPayload(action, context.notePath, context.page, textElements),
      () => reportTextboxActionProgress(options, 'Creating backup...'),
    );

    if (action === 'clean' || action === 'unwrap') {
      reportTextboxActionProgress(options, 'Applying change...');
      await modifySelectedTextbox({...textElements[0].textBox, textContentFull: after[0]});
      await hideLassoBox();
      return {
        message: action === 'clean' ? 'Cleaned unnecessary spaces in one textbox.' : 'Removed line breaks in one textbox.',
        backupPath,
        insertedCount: 1,
        selectedCount: textElements.length,
      };
    }

    reportTextboxActionProgress(options, 'Preparing textboxes...');
    const inserts =
      action === 'join' ? [await buildJoinInsert(textElements, after[0])] : await buildStackedInserts(textElements[0], after);

    const newRects = inserts.map(insert => cloneRect(insert.textRect));
    ensureLayoutFitsPage(newRects, context.pageWidth, context.pageHeight);
    ensureNoCollision(newRects, pageElements, textElements);

    reportTextboxActionProgress(options, 'Applying change...');
    await deleteLassoElements();
    await insertTextBoxes(inserts, action === 'join' ? undefined : options);
    await hideLassoBox();

    return {
      message:
        action === 'join'
          ? `Joined ${textElements.length} textboxes into one.`
          : `Split one textbox into ${inserts.length} textboxes.`,
      backupPath,
      insertedCount: inserts.length,
      selectedCount: textElements.length,
    };
  } finally {
    await recycleElements(lassoElements);
    await recycleElements(pageElements);
  }
}
