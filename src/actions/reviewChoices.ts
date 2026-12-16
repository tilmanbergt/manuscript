/**
 * The Review's choices on plain marks, kept in memory while the plugin's JS runs, per note, by
 * the keys of `domain/reviewChoiceKeys.ts`: they outlive closing the card and reading a page
 * again, as the readings in `manuscriptCache.ts` do. An apply forgets those of its pages.
 */
import type {KeptChoice} from '../domain/reviewChoiceKeys';

const notes = new Map<string, Map<string, KeptChoice>>();

export function keptChoices(notePath: string): Map<string, KeptChoice> {
  let kept = notes.get(notePath);
  if (!kept) {
    kept = new Map();
    notes.set(notePath, kept);
  }
  return kept;
}

/** Keeps `choice` under `key`; what it leaves out stays as kept (an edge nudge keeps "Looks right"). */
export function keepChoice(notePath: string, key: string, choice: KeptChoice): void {
  const kept = keptChoices(notePath);
  kept.set(key, {...kept.get(key), ...choice});
}

/** The choices of these pages go (they were applied). */
export function forgetChoices(notePath: string, pages: number[]): void {
  const kept = notes.get(notePath);
  if (!kept) {
    return;
  }
  [...kept.keys()].filter(key => pages.includes(Number(key.split('|')[0]))).forEach(key => kept.delete(key));
}
