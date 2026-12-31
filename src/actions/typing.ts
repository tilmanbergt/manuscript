import {blockOn} from '../domain/note/follow';
import type {NotePages} from '../domain/note/edit';
import {planTyping, TYPING_BLOCKED, typingBlocked, typingMessage, type TypingPlan} from '../domain/note/plans/typing';
import {takeoverNote} from '../domain/noteTitlesPlan';
import {pageOfStart, type TypingStart} from '../domain/typingStart';
import {planOnShown, type NoteChange} from './note/changeNote';

/**
 * Typing in the note (technical-design-typing-screen.md §3.4): whether it can start, what the text
 * would come to while it is typed, and the change that writes it.
 */

const startOn = (pages: NotePages, start: TypingStart): TypingStart => (start.kind === 'page' ? start : {...start, block: blockOn(pages, start.block)});

/** What on the page is in the way of typing here, or null. */
export async function typingObstacle(notePath: string, start: TypingStart): Promise<string | null> {
  const {plan} = await planOnShown(notePath).note(
    context => typingBlocked(context, startOn(context.pages, start)),
    () => [pageOfStart(start)],
  );
  return plan ? TYPING_BLOCKED : null;
}

/** Where the text would go if it were applied now. */
export async function typingOutcome(notePath: string, start: TypingStart, paragraphs: string[]): Promise<Pick<TypingPlan, 'page' | 'newPages' | 'nextMoves'>> {
  const {plan} = await planOnShown(notePath).note(
    context => planTyping(context, startOn(context.pages, start), paragraphs, new Date()),
    ({page}) => [page],
  );
  return plan;
}

export function typingChange(notePath: string, start: TypingStart, paragraphs: string[]): NoteChange {
  const now = new Date();
  return {
    notePath,
    failure: 'The text could not be written.',
    // Its words are in the typing screen again, not behind Try again.
    returned: true,
    plan: async on => {
      const {context, plan} = await on.note(
        known => planTyping(known, startOn(known.pages, start), paragraphs, now),
        ({page}) => [page],
      );
      return {
        edit: plan.edit,
        pages: context.pages,
        finish: ({backupPath, takenOver, note}) => {
          const taken = takeoverNote(takenOver);
          return {
            message: `${typingMessage(plan)}${taken ? ` ${taken}.` : ''}${note}`,
            backupPath,
            ...(plan.newPages > 0 ? {showPage: plan.page + 1} : {}),
          };
        },
      };
    },
  };
}
