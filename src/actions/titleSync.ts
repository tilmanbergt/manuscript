import {asideTitleTag, formatBlockTag, headingTitleTag, titleTag} from '../domain/blockTag';
import type {HeadingLevel} from '../domain/headingText';
import {planTitles, type TitleWanted} from '../domain/noteTitlesPlan';
import {getSettings} from '../storage/settingsFile';
import {deletePageElements} from '../supernote/noteElements';
import {insertTitles} from '../supernote/noteTitles';
import {readPages} from './note/noteReader';
import {logInfo, logWarn} from '../utils/log';

/**
 * Puts our NOTE titles right on the given pages (technical-design-outline-sections.md §4): over
 * every linked file's divider, the aside divider and every heading of a titled level; adds the missing ones and
 * removes ours that cover nothing they belong to any more. Called through `ownElements.ts`, which
 * puts our links right too; it is safe to run again. Titles made by the user or another
 * plugin stay as they are.
 *
 * It writes the note file; the caller saves the note afterwards (as after any file-API write).
 * A page that can't be written doesn't stop the pages after it. Returns how many titles were added
 * and removed, and the pages that failed, for the caller's message.
 */
export async function syncTitles(
  notePath: string,
  pages: number[],
): Promise<{added: number; removed: number; failed: number[]}> {
  const settings = getSettings();
  const {titleLevels, titleStyles, defaultHeadingLevel} = settings.outline;
  // The aside divider's title looks like a file's (technical-design-aside-area.md §3.3).
  const styleOf = (want: TitleWanted) =>
    want.sourceId !== null || want.aside ? settings.import.fileTitleStyle : titleStyles[want.level as HeadingLevel] ?? 1;
  const tagOf = (want: TitleWanted, now: Date) =>
    want.sourceId !== null ? titleTag(want.sourceId, now) : want.aside ? asideTitleTag(now) : headingTitleTag(want.level, now);
  let added = 0;
  let removed = 0;
  const failed: number[] = [];
  for (const page of [...new Set(pages)].sort((a, b) => a - b)) {
    try {
      let plan = await planPage(notePath, page, titleLevels, defaultHeadingLevel);
      if (plan.remove.length > 0) {
        await deletePageElements(notePath, page, plan.remove);
        removed += plan.remove.length;
        // Deleting renumbers the page: read the textboxes' numbers again before covering them.
        plan = await planPage(notePath, page, titleLevels, defaultHeadingLevel);
      }
      if (plan.insert.length > 0) {
        const now = new Date();
        await insertTitles(
          notePath,
          page,
          plan.insert.map(want => ({
            textBoxNum: want.numInPage,
            rect: want.rect,
            style: styleOf(want),
            userData: formatBlockTag(tagOf(want, now)),
          })),
        );
        added += plan.insert.length;
      }
    } catch (error) {
      logWarn('TitleSync', 'page failed', {page, error: String(error)});
      failed.push(page);
    }
  }
  if (added + removed > 0) {
    logInfo('TitleSync', 'synced', {pages: pages.length, added, removed});
  }
  return {added, removed, failed};
}

async function planPage(notePath: string, page: number, titleLevels: number[], defaultLevel: HeadingLevel) {
  const elements = (await readPages(notePath, [page])).get(page) ?? [];
  return planTitles(elements, titleLevels, defaultLevel);
}
