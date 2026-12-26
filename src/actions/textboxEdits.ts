import {appendFontWarning} from '../domain/fontPaths';
import type {Element, Rect, TextBox} from 'sn-plugin-lib';
import {createBackupPayload} from '../domain/backupPayload';
import {cloneRect, rectWidth} from '../domain/geometry';
import {DEFAULT_TEXTBOX_MEASUREMENT_CALIBRATION} from '../domain/textboxLayout';
import {DEFAULT_FONT_SIZE} from '../domain/textboxModel';
import {actionRefusal, type TextboxActionKind} from '../domain/textboxActionKinds';
import {
  buildActionPreview,
  ensureLayoutFitsPage,
  ensureNoCollision,
  isNormalTextElement,
  sortTextElements,
  type TextboxActionPreview,
} from '../domain/textboxEditPlan';
import {joinedTag, textboxStyle, type StyledTextboxInsert} from '../domain/textboxInsert';
import {backupBeforeChange} from '../storage/backupFile';
import {deleteLassoElements, getLassoElements, getPageContext, hideLassoBox, modifySelectedTextbox, trySaveNote, typeTextbox} from '../supernote/noteElements';
import {insertBuiltElementsInOpenNote, textboxBuilder} from '../supernote/pageElementInsert';
import {recycleElements} from '../supernote/sdkElements';
import {
  estimateTextboxHeight as estimateSharedTextboxHeight,
  getFontWarning,
  resetFontWarnings,
} from '../supernote/textboxMetrics';
import {logWarn} from '../utils/log';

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
async function buildJoinInsert(sorted: TextElement[], joinedText: string): Promise<StyledTextboxInsert> {
  const topmost = sorted[0].textBox;
  const baseRect = cloneRect(topmost.textRect);
  const height = await estimateTextBoxHeightForInsert(
    joinedText,
    rectWidth(baseRect),
    topmost.fontSize || DEFAULT_FONT_SIZE,
    topmost.fontPath || undefined,
  );
  return {
    text: joinedText,
    rect: {...baseRect, bottom: baseRect.top + height},
    userData: joinedTag(sorted[0].userData),
    style: textboxStyle(topmost),
  };
}

/**
 * One textbox per part, stacked where the source textbox was, each as high as its text needs. The
 * first one stays the block it was (its tag: status, linked block); the others are new text.
 */
async function buildStackedInserts(element: TextElement, parts: string[]): Promise<StyledTextboxInsert[]> {
  const sourceTextBox = element.textBox;
  const sourceRect = cloneRect(sourceTextBox.textRect);
  const width = rectWidth(sourceRect);
  const fontSize = sourceTextBox.fontSize || DEFAULT_FONT_SIZE;
  const inserts: StyledTextboxInsert[] = [];
  let top = sourceRect.top;
  for (const part of parts) {
    const height = await estimateTextBoxHeightForInsert(part, width, fontSize, sourceTextBox.fontPath || undefined);
    const rect: Rect = {left: sourceRect.left, top, right: sourceRect.right, bottom: top + height};
    inserts.push({text: part, rect, userData: inserts.length === 0 ? element.userData : null, style: textboxStyle(sourceTextBox)});
    top = rect.bottom + TEXTBOX_GAP;
  }
  return inserts;
}

/**
 * Puts the new textboxes on the page with their tags. The old ones are off the page by now: should
 * NOTE refuse, their text goes back in without the tags rather than not at all. Returns whether
 * the tags are on the page.
 */
async function insertTextBoxes(page: number, inserts: StyledTextboxInsert[], options?: TextboxActionExecutionOptions): Promise<boolean> {
  try {
    await insertBuiltElementsInOpenNote(page, inserts.map(textboxBuilder), 'Could not put the new textboxes on the page.');
    return true;
  } catch (error) {
    logWarn('TextboxActions', 'inserted without tags', error);
  }
  for (const [index, insert] of inserts.entries()) {
    await typeTextbox(insert);
    reportTextboxActionProgress(options, `Created ${index + 1} out of ${inserts.length} textboxes.`);
  }
  return !inserts.some(insert => insert.userData);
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

    const newRects = inserts.map(insert => cloneRect(insert.rect));
    ensureLayoutFitsPage(newRects, context.pageWidth, context.pageHeight);
    ensureNoCollision(newRects, pageElements, textElements);

    reportTextboxActionProgress(options, 'Applying change...');
    await deleteLassoElements();
    const tagged = await insertTextBoxes(context.page, inserts, options);
    await hideLassoBox();
    const saved = await trySaveNote();

    return {
      message:
        (action === 'join'
          ? `Joined ${textElements.length} textboxes into one.`
          : `Split one textbox into ${inserts.length} textboxes.`) +
        (tagged ? '' : ' Its status and its link to a file could not be kept.') +
        (saved ? '' : ' NOTE did not confirm that it saved the note.'),
      backupPath,
      insertedCount: inserts.length,
      selectedCount: textElements.length,
    };
  } finally {
    await recycleElements(lassoElements);
    await recycleElements(pageElements);
  }
}
