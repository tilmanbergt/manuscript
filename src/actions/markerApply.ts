import {marksEdit} from '../domain/note/plans/marks';
import type {EditMarkerApplyPlan} from '../domain/markerTypes';
import {plural} from '../domain/plural';
import {getSettings} from '../storage/settingsFile';
import {estimateTextboxHeight} from '../supernote/textboxMetrics';
import {logWarn} from '../utils/log';
import {getEditMarkerCalibration} from './markerCalibration';
import type {NoteChange} from './note/changeNote';
import {markPenEditsApplied, penEditEntries} from './penEditReview';

/**
 * Applying the ready edit marks of one or more pages (technical-design-manuscript.md §4.5) as one
 * change of the note (`domain/note/plans/marks.ts`).
 */

/** `leftForLater`: pen edits still waiting for their text; named in the result, they stay for later. */
export function marksChange(plans: EditMarkerApplyPlan[], leftForLater = 0): NoteChange {
  if (plans.length === 0) {
    throw new Error('No recognized edit marker operations are ready to apply.');
  }
  const {notePath} = plans[0];
  const penEditIds = plans.flatMap(plan => plan.penEditIds);
  const calibration = getEditMarkerCalibration();
  return {
    notePath,
    failure: 'The changes could not be applied.',
    marks: plans.map(({page}) => ({page, gone: 'applied'})),
    plan: async on => {
      const pages = await on.pages(plans.map(plan => plan.page));
      const context = {
        pages,
        settings: getSettings(),
        penEntries: await penEditEntries(penEditIds),
        measureHeight: (text: string, width: number, fontSize: number, fontPath: string | undefined, addEmpty = true) =>
          estimateTextboxHeight(text, width, fontSize, fontPath, calibration, addEmpty),
      };
      const {edit, moved} = await marksEdit(context, plans);
      return {
        edit,
        pages,
        finish: async ({backupPath, note}) => {
          await markPenEditsApplied(penEditIds).catch(error => logWarn('EditMarkerActions', 'pen edits not marked applied', error));
          return {message: `${appliedMessage(plans, moved, leftForLater)}${note}`, backupPath};
        },
      };
    },
  };
}

function appliedMessage(plans: EditMarkerApplyPlan[], moved: number, leftForLater: number): string {
  const changes = plans.reduce((sum, plan) => sum + plan.changes.length, 0);
  const marks = plans.reduce((sum, plan) => sum + plan.recognizedMarkerNums.length, 0);
  const where = plans.length > 1 ? ` on ${plural(plans.length, 'page')}` : '';
  const left = leftForLater > 0 ? ` ${plural(leftForLater, 'pen edit')} left for later.` : '';
  const movedNote = moved > 0 ? ` Moved ${plural(moved, 'paragraph')} below down to make room.` : '';
  return `Applied ${plural(changes, 'change')}${where} and removed ${plural(marks, 'marker')}.${left}${movedNote}`;
}
