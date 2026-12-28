import {takeoverNote} from '../domain/noteTitlesPlan';
import type {NotePages} from '../domain/note/edit';
import {blockOn} from '../domain/note/follow';
import type {OutlineBlock} from '../domain/outlineModel';
import {planThinking, thinkingPlace, type MoveSource, type ThinkingChange, type ThinkingPlan} from '../domain/note/plans/thinking';
import {sectionTitle, type TextPlace} from '../domain/thinkingLinks';
import type {NewThinkingPage, ThinkingPage} from '../domain/thinkingPages';
import {userMessage} from '../domain/userMessage';
import {logWarn} from '../utils/log';
import {planOnShown, type ChangeDone, type NoteChange} from './note/changeNote';
import type {WriteResult} from './note/noteWriter';
import {checkPageCount, type PlanOn} from './note/planContext';
import {eraseNote} from './noteEdit';

/**
 * Making a thinking page, moving a comment or a paragraph there, and linking to it
 * (technical-design-thinking-pages.md §5.1), as one edit of the note. The text is on the thinking
 * page before it goes from where it was, so a failure on the way never loses it.
 */

export type {MoveSource};

export type ThinkingRequest = {
  notePath: string;
  /** The note's pages when the outline was read. */
  pageCount: number;
  /** An open thinking page, or a new one to make. */
  target: ThinkingPage | NewThinkingPage;
  /** The text to move there; null makes an empty new page. */
  source: MoveSource | null;
  /** The section the page links back to, if any. */
  home: OutlineBlock | null;
};

/** The place a text would get on an existing thinking page, for the question before it moves. */
export async function checkThinkingPlace(notePath: string, source: MoveSource, target: ThinkingPage): Promise<TextPlace> {
  const {plan} = await planOnShown(notePath).note(
    context => thinkingPlace(context, sourceOn(context.pages, source), {...target, block: blockOn(context.pages, target.block)}),
    () => [target.page, target.lastPage],
  );
  return plan;
}

const sourceOn = (pages: NotePages, source: MoveSource): MoveSource =>
  source.kind === 'paragraph' ? {...source, block: blockOn(pages, source.block)} : source;

/** The request with its textboxes where they are on these pages. */
function requestOn(pages: NotePages, {target, source, home}: ThinkingRequest): ThinkingChange {
  return {
    target: 'block' in target ? {...target, block: blockOn(pages, target.block)} : target,
    source: source && sourceOn(pages, source),
    home: home && blockOn(pages, home),
  };
}

async function planRequest(on: PlanOn, request: ThinkingRequest, now: Date): Promise<{plan: ThinkingPlan; pages: NotePages}> {
  const {pageCount, target, source, home} = request;
  const {context, plan} = await on.note(
    async known => {
      checkPageCount(known, pageCount);
      return planThinking(known, requestOn(known.pages, request), now);
    },
    () => [
      ...('block' in target ? [target.page, target.lastPage] : []),
      ...(source?.kind === 'paragraph' ? [source.block.page] : []),
      ...(home ? [home.page] : []),
    ],
  );
  return {plan, pages: context.pages};
}

/** Why the section's link is not on the page, for the message; "" when it is there. A missing link never stops the text from moving. */
function linkNoteOf({noRoom}: ThinkingPlan, {linkError}: WriteResult, name: string, home: OutlineBlock): string {
  if (noRoom) {
    return ` No room for another link on ${name}: move a link or make space under the title.`;
  }
  return linkError
    ? ` The link to “${sectionTitle(home.text)}” could not be written: ${userMessage(linkError, 'NOTE gave no reason.')}`
    : '';
}

/**
 * Makes a thinking page or uses an open one, writes the text there, links it to its section and
 * takes the text from where it was. `from`: the page a comment is on.
 */
export function thinkingMove(request: ThinkingRequest, from: number): NoteChange {
  const {notePath, target, source, home} = request;
  const existing = 'block' in target;
  const now = new Date();
  return {
    notePath,
    failure: source ? 'The text could not be moved. It is still where it was.' : 'The thinking page could not be made.',
    ...(source?.kind === 'comment' ? {marks: [{page: from, gone: [{penEditId: source.id}]}]} : {}),
    plan: async on => {
      if (existing && !source) {
        throw new Error('There is nothing to move.');
      }
      const {plan, pages} = await planRequest(on, request, now);
      return {
        edit: plan.edit,
        pages,
        finish: async result => {
          const linkNote = home ? linkNoteOf(plan, result, target.name, home) : '';
          const taken = takeoverNote(result.takenOver);
          const where = existing ? `Moved to ${target.name}.` : `${target.name} is on page ${plan.page + 1}.`;
          const message = `${where}${linkNote}${taken ? ` ${taken}.` : ''}${result.note}`;
          const problem = linkNote !== '';
          return source?.kind === 'comment' ? removeComment(source.id, message, problem) : {message, backupPath: result.backupPath, problem};
        },
      };
    },
  };
}

/** Takes the comment whose text stands on the thinking page now off its page. */
async function removeComment(id: string, message: string, problem: boolean): Promise<ChangeDone> {
  try {
    const {backupPath} = await eraseNote(id);
    return {message, backupPath, problem};
  } catch (error) {
    logWarn('ThinkingPages', 'comment not removed', error);
    const reason = userMessage(error, 'it could not be removed.');
    return {message: `${message} The comment is still on its page too, so the text exists twice: ${reason}`, backupPath: null, problem: true};
  }
}

/** Links an open thinking page to a section. */
export function thinkingLink(request: ThinkingRequest & {target: ThinkingPage; home: OutlineBlock}): NoteChange {
  const {notePath, target, home} = request;
  const now = new Date();
  return {
    notePath,
    failure: 'The link could not be written.',
    plan: async on => {
      const {plan, pages} = await planRequest(on, {...request, source: null}, now);
      return {
        edit: plan.edit,
        pages,
        finish: result => {
          const linkNote = linkNoteOf(plan, result, target.name, home);
          return linkNote
            ? {message: `${linkNote}${result.note}`.trim(), backupPath: null, problem: true}
            : {message: `“${sectionTitle(home.text)}” is linked on ${target.name}.${result.note}`, backupPath: null};
        },
      };
    },
  };
}
