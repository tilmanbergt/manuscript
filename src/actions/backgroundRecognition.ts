/**
 * Recognising a tag's handwriting right after the tag (technical-design-pen-up-record.md §5): one
 * tag at a time on the host queue, which pauses while a tag runs. The text is stored with the tag
 * as when the review recognises it; the review waits for a recognition already under way instead
 * of starting its own. Runs unless Settings → Diagnostics → Calm tagging switches it off.
 */
import {getSettings} from '../storage/settingsFile';
import {queueHostWork} from './hostWork';
import {recognizePenEdit} from './penEditReview';
import {markRecognitionInFlight} from './recognitionInFlight';

const counts = {queued: 0, done: 0, failed: 0, cancelled: 0, msTotal: 0};

export function backgroundRecognitionOn(): boolean {
  return getSettings().experimental.backgroundRecognition;
}

/**
 * Queues the recognition of a tag just stored; nothing when the switch is off. A recognition the
 * Review's cancel stopped comes back still waiting and is queued once more.
 */
export function recognizeInBackground(id: string, page: number, again = true): void {
  if (!backgroundRecognitionOn()) {
    return;
  }
  counts.queued += 1;
  queueHostWork('recognize', async () => {
    const start = Date.now();
    const done = recognizePenEdit(id, page, {fromBackground: true});
    const finished = markRecognitionInFlight(id, done);
    try {
      const state = await done;
      if (state?.status === 'waiting') {
        counts.cancelled += 1;
        if (again) {
          recognizeInBackground(id, page, false);
        }
      } else if (state && state.status !== 'failed') {
        counts.done += 1;
      } else {
        counts.failed += 1;
      }
    } catch (error) {
      counts.failed += 1;
      throw error;
    } finally {
      counts.msTotal += Date.now() - start;
      finished();
    }
  });
}

export function backgroundRecognitionSnapshot(): Record<string, number | null> {
  const settled = counts.done + counts.failed + counts.cancelled;
  return {...counts, msAverage: settled > 0 ? Math.round(counts.msTotal / settled) : null};
}
