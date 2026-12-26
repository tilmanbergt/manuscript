import {formatBlockTag, linkTag, parseBlockTag} from '../domain/blockTag';
import {failedTitlesNote} from '../domain/noteTitlesPlan';
import {plural} from '../domain/plural';
import {linkTargets, planLinks, type LinkFix} from '../domain/thinkingLinks';
import {getSettings} from '../storage/settingsFile';
import {deletePageElements, saveNote} from '../supernote/noteElements';
import {insertLinks} from '../supernote/noteLinkElements';
import {timed} from '../utils/perf';
import {forgetOutline, mayHaveLinks, rememberLink, rememberOutline} from './manuscriptCache';
import {scanTextBoxes} from './textboxScan';
import {syncTitles} from './titleSync';
import {logInfo, logWarn} from '../utils/log';

/**
 * The elements of ours that follow the text: NOTE titles over headings and files, and the links on
 * thinking pages (technical-design-thinking-pages.md §5.3). One call puts both right after anything
 * that moves text or pages. Safe to run again.
 */

/**
 * Puts our links right: one whose section moved to another page or got another title is written anew
 * on its place. A link whose section is gone stays, and so do links of others. Reads the whole note,
 * so only for a note that may have links of ours. Saves the note when it changed some, and returns how
 * many.
 */
export async function syncLinks(notePath: string): Promise<number> {
  if (!mayHaveLinks(notePath)) {
    return 0;
  }
  const scan = await timed('links.scan', () =>
    scanTextBoxes({notePath, currentPage: null, scope: 'wholeNote', config: getSettings().export.rules}),
  );
  const fixes = planLinks(scan.links, linkTargets(scan.items.map(item => ({id: parseBlockTag(item.userData)?.id ?? null, text: item.text, page: item.page}))));
  if (fixes.length === 0) {
    rememberOutline(notePath, scan.scannedPages.length, scan);
    return 0;
  }
  const byPage = new Map<number, LinkFix[]>();
  fixes.forEach(fix => byPage.set(fix.link.page, [...(byPage.get(fix.link.page) ?? []), fix]));
  const now = new Date();
  for (const [page, pageFixes] of byPage) {
    await deletePageElements(notePath, page, pageFixes.map(fix => fix.link.numInPage));
    await insertLinks(
      notePath,
      page,
      pageFixes.map(({link, target, text}) => ({
        rect: link.rect,
        destPage: target.page,
        text,
        userData: formatBlockTag(linkTag(link.to, now)),
      })),
    );
  }
  // What a scan read before has other element numbers now.
  forgetOutline(notePath);
  rememberLink(notePath);
  await saveNote('putting the links right');
  logInfo('OwnElements', 'links put right', {links: scan.links.length, fixed: fixes.length});
  return fixes.length;
}

/**
 * Puts our titles right on the given pages, then our links anywhere in the note. What failed comes
 * back as a sentence for the action's message ("" for none): the text itself is written by then.
 */
export async function syncOwnElements(notePath: string, pages: number[]): Promise<{changed: string[]; failed: string}> {
  const {added, removed, failed} = await syncTitles(notePath, pages);
  let links = 0;
  let linksNote = '';
  try {
    links = await syncLinks(notePath);
  } catch (error) {
    logWarn('OwnElements', 'links not put right', error);
    linksNote = ' The links on the thinking pages could not be put right: Restore titles in Settings tries again.';
  }
  const changed = [
    added > 0 ? `${plural(added, 'title')} added` : null,
    removed > 0 ? `${plural(removed, 'title')} removed` : null,
    links > 0 ? `${plural(links, 'link')} put right` : null,
  ].filter((part): part is string => !!part);
  return {changed, failed: `${failedTitlesNote(failed)}${linksNote}`};
}

/**
 * Puts our titles and links right on every page of the note (Restore titles): titles over every
 * divider and titled heading, ours left over anywhere removed, then saves the note.
 */
export async function restoreTitles(notePath: string, pageCount: number): Promise<string> {
  const {changed, failed} = await syncOwnElements(notePath, Array.from({length: pageCount}, (_, page) => page));
  if (changed.length > 0) {
    await saveNote('restoring the titles');
  }
  if (changed.length === 0 && !failed) {
    return 'Every file and heading has its title.';
  }
  return `${changed.length > 0 ? `${changed.join(', ')}.` : ''}${failed}`.trim();
}
