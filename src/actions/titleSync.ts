import {asideTitleTag, formatBlockTag, headingTitleTag, titleTag} from '../domain/blockTag';
import type {HeadingLevel} from '../domain/headingText';
import type {Element} from 'sn-plugin-lib';
import type {BackupTitle} from '../domain/backupPayload';
import {failedTitlesNote, planTakeover, planTitles, titleRect, type TitleWanted} from '../domain/noteTitlesPlan';
import type {PageElementData} from '../domain/textboxModel';
import {getSettings} from '../storage/settingsFile';
import {plural} from '../domain/plural';
import {deletePageElements, readPageElements, saveNote} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {insertTitles} from '../supernote/noteTitles';

/**
 * Puts our NOTE titles right on the given pages (technical-design-outline-sections.md §4): over
 * every linked file's divider, the aside divider and every heading of a titled level; adds the missing ones and
 * removes ours that cover nothing they belong to any more. The same call after an import, an
 * Outline apply and on Restore titles; it is safe to run again. Titles made by the user or another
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
      console.warn('[TitleSync] page failed', JSON.stringify({page, error: String(error)}));
      failed.push(page);
    }
  }
  if (added + removed > 0) {
    console.log('[TitleSync] synced', JSON.stringify({pages: pages.length, added, removed}));
  }
  return {added, removed, failed};
}

async function planPage(notePath: string, page: number, titleLevels: number[], defaultLevel: HeadingLevel) {
  const elements = await readPageElements(notePath, page);
  try {
    return planTitles(elements as unknown as PageElementData[], titleLevels, defaultLevel);
  } finally {
    await recycleElements(elements);
  }
}

/**
 * Puts our titles right on every page of the note (Restore titles): over every divider and titled
 * heading, and removes ours left over anywhere (a deleted textbox may have left its title on any
 * page), then saves the note.
 */
export async function restoreTitles(notePath: string, pageCount: number): Promise<string> {
  const pages = Array.from({length: pageCount}, (_, page) => page);
  const {added, removed, failed} = await syncTitles(notePath, pages);
  if (added + removed > 0) {
    await saveNote('restoring the titles');
  }
  if (added + removed === 0 && failed.length === 0) {
    return 'Every file and heading has its title.';
  }
  return `${plural(added, 'title')} added${removed ? `, ${removed} removed` : ''}.${failedTitlesNote(failed)}`;
}

/** Per page: the titles of others that go, and the textboxes they covered, now marked. */
export type Takeover = {
  pages: Map<number, {titles: number[]; marked: Element[]}>;
  /** The titles as they were, for the backup. */
  backup: BackupTitle[];
};

/**
 * Takes over the NOTE titles of others on the pages an Outline apply or a Clean up rewrites
 * (technical-design-note-title-takeover.md §4): the covered textboxes get their new `userData` in
 * `read` itself, so every write that follows (moved, restyled, cut into pieces) carries the mark;
 * the caller deletes the titles with its other removals and writes the marked textboxes it
 * doesn't write anyway; `syncTitles` then puts our titles over them.
 */
export function takeOverTitles(read: Map<number, Element[]>, now: Date): Takeover {
  const pages = new Map<number, {titles: number[]; marked: Element[]}>();
  const backup: BackupTitle[] = [];
  for (const [page, elements] of read) {
    const plan = planTakeover(elements as unknown as PageElementData[], now);
    if (plan.titles.length === 0) {
      continue;
    }
    const marked = elements.filter(element => plan.textboxes.has(element.numInPage));
    for (const element of marked) {
      element.userData = plan.textboxes.get(element.numInPage) ?? element.userData;
    }
    for (const element of elements) {
      if (plan.titles.includes(element.numInPage) && element.title) {
        backup.push({page, rect: titleRect(element.title), style: element.title.style});
      }
    }
    pages.set(page, {titles: plan.titles, marked});
  }
  return {pages, backup};
}

/** The textboxes a takeover marked that the caller doesn't write anyway (`written`: their numbers). */
export function unwrittenMarked(takeover: Takeover, page: number, written: Set<number>): Element[] {
  return (takeover.pages.get(page)?.marked ?? []).filter(element => !written.has(element.numInPage));
}
