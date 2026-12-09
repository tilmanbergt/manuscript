/**
 * The textbox actions, which of them a selection allows, and their names in the UI (one label per
 * action, DEVELOPMENT-POLICY §4).
 */

export type TextboxActionKind = 'split' | 'splitParagraphs' | 'join' | 'clean' | 'unwrap';

export type TextboxActionAvailability = Record<TextboxActionKind, boolean>;

export function createEmptyAvailability(): TextboxActionAvailability {
  return {
    split: false,
    join: false,
    clean: false,
    unwrap: false,
    splitParagraphs: false,
  };
}

/** The actions on the lasso screen, in this order. */
export const ACTION_ORDER: TextboxActionKind[] = [
  'split',
  'splitParagraphs',
  'join',
  'clean',
  'unwrap',
];

/** One name per action: toolbar button, screen, dialog title (DEVELOPMENT-POLICY §4). */
export const ACTION_LABELS: Record<TextboxActionKind, string> = {
  split: 'Split Sentences',
  splitParagraphs: 'Split Paragraphs',
  join: 'Join Text Boxes',
  clean: 'Clean Spaces',
  unwrap: 'Remove Line Breaks',
};

/** What the action shows while it runs. */
export const ACTION_PROGRESS_LABELS: Record<TextboxActionKind, string> = {
  split: 'Splitting sentences…',
  splitParagraphs: 'Splitting paragraphs…',
  join: 'Joining textboxes…',
  clean: 'Cleaning spaces…',
  unwrap: 'Removing line breaks…',
};

/**
 * Why an action was refused, as the toolbar action says it: "Can't Split Sentences: only one
 * sentence." The reason is the one the lasso screen shows greyed (`buildActionPreview`).
 */
export function actionRefusal(action: TextboxActionKind, reason: string): string {
  return `Can't ${ACTION_LABELS[action]}: ${reason}.`;
}
