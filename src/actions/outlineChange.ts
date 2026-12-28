import {cleanupEdit, cleanupMessage, checkCleanup, type CleanupCheck} from '../domain/note/plans/cleanup';
import {checkRebuild, outlineEdit, outlineMessage, type RebuildCheck} from '../domain/note/plans/outline';
import type {PlanContext} from '../domain/note/plans/pageCheck';
import type {OutlineBlock} from '../domain/outlineModel';
import {plannedOrder, type PlannedChange, type PlannedOrder} from '../domain/outlinePlan';
import {blocksOn} from '../domain/note/follow';
import {planOnShown, type NoteChange} from './note/changeNote';

/**
 * The outline's planned changes and Clean up layout: checked and turned into an edit on the note in
 * memory (`domain/note/plans/`).
 */

export type OutlineCheck = RebuildCheck | CleanupCheck;

const checkPlanned = async (context: PlanContext, blocks: OutlineBlock[], planned: PlannedOrder): Promise<OutlineCheck> =>
  planned.cleanup ? checkCleanup(context, blocks, planned) : checkRebuild(context, blocks, planned);

/** Which pages the plan touches, and what is in the way there. */
export async function checkOutlineChange(
  notePath: string,
  blocks: OutlineBlock[],
  planned: PlannedOrder,
): Promise<OutlineCheck> {
  const {plan} = await planOnShown(notePath).note<OutlineCheck>(
    context => checkPlanned(context, blocks, planned),
    check => check.pages,
  );
  return plan;
}

/** The planned changes as one change of the note, as `check` found them possible. */
export function outlineChange(notePath: string, blocks: OutlineBlock[], plan: PlannedChange[], check: OutlineCheck): NoteChange {
  const now = new Date();
  return {
    notePath,
    failure: 'The changes could not be applied.',
    plan: async on => {
      const {context, plan: made} = await on.note(
        async note => {
          const current = blocksOn(note.pages, blocks);
          const planned = plannedOrder(current, plan);
          // Textboxes with other numbers than checked: the pages are looked at again.
          const found = current === blocks ? check : await checkPlanned(note, current, planned);
          const [blocker] = found.blockers;
          if (blocker) {
            throw new Error(`Page ${blocker.page + 1} ${blocker.reason}.`);
          }
          const cleanup = 'kind' in found;
          return {
            check: found,
            edit: await (cleanup ? cleanupEdit(note, current, found, now) : outlineEdit(note, current, planned, found, now)),
            message: (takenOver: number) => (cleanup ? cleanupMessage(found) : outlineMessage(planned, found, takenOver)),
          };
        },
        planned => planned.check.pages,
      );
      return {
        edit: made.edit,
        pages: context.pages,
        finish: ({backupPath, takenOver, note}) => ({message: `${made.message(takenOver)}${note}`, backupPath}),
      };
    },
  };
}
