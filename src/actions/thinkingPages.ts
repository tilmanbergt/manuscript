import {takeoverNote} from '../domain/noteTitlesPlan';
import type {OutlineBlock} from '../domain/outlineModel';
import {planThinking, thinkingPlace, type MoveSource, type ThinkingPlan} from '../domain/note/plans/thinking';
import {sectionTitle, type TextPlace} from '../domain/thinkingLinks';
import type {NewThinkingPage, ThinkingPage} from '../domain/thinkingPages';
import {userMessage, withBackup} from '../domain/userMessage';
import {logWarn} from '../utils/log';
import {isPartlyWritten, writeEdit, type WriteResult} from './note/noteWriter';
import {checkPageCount, planOnNote} from './note/planContext';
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

/** `problem`: the text is on its new place, but something after that failed. */
export type ThinkingResult = {message: string; problem: boolean};

/** The place a text would get on an existing thinking page, for the question before it moves. */
export async function checkThinkingPlace(notePath: string, source: MoveSource, target: ThinkingPage): Promise<TextPlace> {
  const {plan} = await planOnNote(
    notePath,
    context => thinkingPlace(context, source, target),
    () => [target.page, target.lastPage],
  );
  return plan;
}

async function write(
  {notePath, pageCount, target, source, home}: ThinkingRequest,
  onProgress: (message: string) => void,
): Promise<{plan: ThinkingPlan; result: WriteResult; linkNote: string}> {
  const now = new Date();
  const {plan} = await planOnNote(
    notePath,
    context => {
      checkPageCount(context, pageCount);
      return planThinking(context, {target, source, home}, now);
    },
    () => [
      ...('block' in target ? [target.page, target.lastPage] : []),
      ...(source?.kind === 'paragraph' ? [source.block.page] : []),
      ...(home ? [home.page] : []),
    ],
  );
  const result = await writeEdit(notePath, plan.edit, onProgress);
  return {plan, result, linkNote: home ? linkNoteOf(plan, result, target.name, home) : ''};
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
 * takes the text from where it was. Throws when nothing was moved.
 */
export async function moveToThinkingPage(
  request: ThinkingRequest,
  onProgress: (message: string) => void,
): Promise<ThinkingResult> {
  const {target, source} = request;
  const existing = 'block' in target;
  if (existing && !source) {
    throw new Error('There is nothing to move.');
  }
  onProgress('Preparing the thinking page…');
  let written: Awaited<ReturnType<typeof write>>;
  try {
    written = await write(request, onProgress);
  } catch (error) {
    if (!isPartlyWritten(error)) {
      throw error;
    }
    return {message: userMessage(error, 'The change is only partly on the note: no text is lost, but some may be there twice.'), problem: true};
  }
  const {plan, result, linkNote} = written;
  const taken = takeoverNote(result.takenOver);
  const where = existing ? `Moved to ${target.name}.` : `${target.name} is on page ${plan.page + 1}.`;
  const message = `${where}${linkNote}${taken ? ` ${taken}.` : ''}${result.note}`;
  const problem = linkNote !== '';
  if (source?.kind !== 'comment') {
    return {message: withBackup(message, result.backupPath), problem};
  }
  try {
    const {backupPath} = await eraseNote(source.id);
    return {message: withBackup(message, backupPath), problem};
  } catch (error) {
    logWarn('ThinkingPages', 'comment not removed', error);
    return {
      message: `${message} The comment is still on its page too, so the text exists twice: ${userMessage(error, 'it could not be removed.')}`,
      problem: true,
    };
  }
}

/** Links an open thinking page to a section. */
export async function linkToThinkingPage(request: ThinkingRequest & {target: ThinkingPage; home: OutlineBlock}): Promise<ThinkingResult> {
  const {linkNote, result} = await write({...request, source: null}, () => undefined);
  return linkNote
    ? {message: `${linkNote}${result.note}`.trim(), problem: true}
    : {message: `“${sectionTitle(request.home.text)}” is linked on ${request.target.name}.${result.note}`, problem: false};
}
