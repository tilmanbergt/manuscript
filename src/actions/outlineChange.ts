import {cleanupEdit, cleanupMessage, checkCleanup, type CleanupCheck} from '../domain/note/plans/cleanup';
import {checkRebuild, outlineEdit, outlineMessage, type RebuildCheck} from '../domain/note/plans/outline';
import type {OutlineBlock} from '../domain/outlineModel';
import type {PlannedOrder} from '../domain/outlinePlan';
import {writeEdit} from './note/noteWriter';
import {planOnNote} from './note/planContext';

/**
 * The outline's planned changes and Clean up layout: checked and turned into an edit on the note in
 * memory (`domain/note/plans/`), written by the one writer (`note/noteWriter.ts`).
 */

export type OutlineCheck = RebuildCheck | CleanupCheck;

/** Which pages the plan touches, and what is in the way there. */
export async function checkOutlineChange(
  notePath: string,
  blocks: OutlineBlock[],
  planned: PlannedOrder,
): Promise<OutlineCheck> {
  const {plan} = await planOnNote<OutlineCheck>(
    notePath,
    context => (planned.cleanup ? checkCleanup(context, blocks, planned) : checkRebuild(context, blocks, planned)),
    check => check.pages,
  );
  return plan;
}

export async function applyOutlineChange(
  notePath: string,
  blocks: OutlineBlock[],
  planned: PlannedOrder,
  check: OutlineCheck,
  onProgress: (message: string) => void,
): Promise<{message: string; backupPath: string | null}> {
  const now = new Date();
  const cleanup = 'kind' in check;
  const {plan: edit} = await planOnNote(
    notePath,
    context => (cleanup ? cleanupEdit(context, blocks, check, now) : outlineEdit(context, blocks, planned, check, now)),
    () => check.pages,
  );
  const {backupPath, takenOver, note} = await writeEdit(notePath, edit, onProgress);
  const message = cleanup ? cleanupMessage(check) : outlineMessage(planned, check, takenOver);
  return {message: `${message}${note}`, backupPath};
}
