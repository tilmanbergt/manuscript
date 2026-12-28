import {marksEdit} from '../domain/note/plans/marks';
import type {EditMarkerApplyPlan} from '../domain/markerTypes';
import {plural} from '../domain/plural';
import {getSettings} from '../storage/settingsFile';
import {estimateTextboxHeight} from '../supernote/textboxMetrics';
import {logWarn} from '../utils/log';
import {getEditMarkerCalibration} from './markerCalibration';
import {readPages} from './note/noteReader';
import {writeEdit} from './note/noteWriter';
import {markPenEditsApplied, penEditEntries} from './penEditReview';

/**
 * Applying the ready edit marks of one or more pages (technical-design-manuscript.md §4.5) as one
 * edit of the note (`domain/note/plans/marks.ts`), written by the one writer.
 */

type EditMarkerApplyOptions = {
  onProgress?: (message: string) => void;
  /** Pen edits still waiting for their text: named in the result, they stay for later. */
  leftForLater?: number;
};

/** `backupPath` is null while backups are off (Settings). */
export async function applyMarkerPlans(
  plans: EditMarkerApplyPlan[],
  {onProgress = () => undefined, leftForLater = 0}: EditMarkerApplyOptions = {},
): Promise<{message: string; backupPath: string | null}> {
  if (plans.length === 0) {
    throw new Error('No recognized edit marker operations are ready to apply.');
  }
  const {notePath} = plans[0];
  const penEditIds = plans.flatMap(plan => plan.penEditIds);
  const calibration = getEditMarkerCalibration();
  const context = {
    pages: await readPages(notePath, plans.map(plan => plan.page)),
    settings: getSettings(),
    penEntries: await penEditEntries(penEditIds),
    measureHeight: (text: string, width: number, fontSize: number, fontPath: string | undefined, addEmpty = true) =>
      estimateTextboxHeight(text, width, fontSize, fontPath, calibration, addEmpty),
  };
  const {edit, moved} = await marksEdit(context, plans);
  const {backupPath, note} = await writeEdit(notePath, edit, onProgress);
  await markPenEditsApplied(penEditIds).catch(error => logWarn('EditMarkerActions', 'pen edits not marked applied', error));

  const changes = plans.reduce((sum, plan) => sum + plan.changes.length, 0);
  const marks = plans.reduce((sum, plan) => sum + plan.recognizedMarkerNums.length, 0);
  const where = plans.length > 1 ? ` on ${plural(plans.length, 'page')}` : '';
  const left = leftForLater > 0 ? ` ${plural(leftForLater, 'pen edit')} left for later.` : '';
  const movedNote = moved > 0 ? ` Moved ${plural(moved, 'paragraph')} below down to make room.` : '';
  return {
    message: `Applied ${plural(changes, 'change')}${where} and removed ${plural(marks, 'marker')}.${left}${movedNote}${note}`,
    backupPath,
  };
}
