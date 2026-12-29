/**
 * The Manuscript card's buttons at the bottom right (technical-design-bottom-strip.md §2): which
 * ones show and what they are called. A label says only the verb, because the row also holds the
 * page buttons and must fit: at most `MAX_LABEL` characters, no file names, and no numbers except
 * the page to go to. The details are in `spoken`, for screen readers.
 */
import {plural} from './plural';

export const MAX_LABEL = 14;

export type FooterButton = {label: string; spoken: string; busyLabel?: string} & (
  | {kind: 'updateFiles' | 'applyAll' | 'applyPlan'}
  /** `page`: the page applied, or gone to. */
  | {kind: 'applyPage' | 'nextEdits' | 'goToPage'; page: number}
);

export type FooterFacts = {
  tab: 'review' | 'thinking' | 'files' | 'settings';
  /** The page the Review shows. */
  shownPage: number;
  /** Pages with changes that can be applied, in page order. */
  readyPages: number[];
  /** Changes ready on all pages read. */
  readyCount: number;
  /** Linked files Update would write. */
  files: {name: string; changedBlocks: number; isNew: boolean}[];
  /** Update would also write the folder's index.txt. */
  indexStale: boolean;
  /** Files were added to the note: the card is out of date and only closes. */
  added: boolean;
  /** Something is done with the linked files right now. */
  filesBusy: boolean;
  /** Planned heading changes or a clean up; `editsOn`: a page they touch whose edits come first. */
  plan: {count: number; cleanup: boolean; editsOn: number | null};
};

const APPLYING = 'Applying…';

const goTo = (page: number): FooterButton => ({kind: 'goToPage', page, label: `Go to page ${page + 1}`, spoken: `Go to page ${page + 1}, which has edits waiting`});

function updateFiles({files, indexStale}: FooterFacts): FooterButton {
  const [first] = files;
  const spoken =
    files.length > 1
      ? `Update ${plural(files.length, 'file')}`
      : first
      ? `${first.isNew ? 'Create' : 'Update'} ${first.name}${first.changedBlocks > 0 && !first.isNew ? `, ${plural(first.changedBlocks, 'changed block')}` : ''}`
      : indexStale
      ? 'Update index.txt'
      : 'Update file';
  return {kind: 'updateFiles', label: files.length > 1 ? 'Update files' : 'Update file', busyLabel: 'Writing…', spoken};
}

function reviewButton(facts: FooterFacts): FooterButton | null {
  const {readyPages, readyCount, shownPage, files, indexStale, added} = facts;
  if (added) {
    return null;
  }
  if (readyCount === 0) {
    return files.length > 0 || indexStale ? updateFiles(facts) : null;
  }
  if (readyPages.includes(shownPage)) {
    return {kind: 'applyPage', page: shownPage, label: 'Apply page', busyLabel: APPLYING, spoken: `Apply page ${shownPage + 1}`};
  }
  if (readyPages.length === 0) {
    return {kind: 'applyAll', label: 'Apply', busyLabel: APPLYING, spoken: `Apply ${plural(readyCount, 'edit')}`};
  }
  // Nothing ready on the page shown: the next page that has (after it, else the first).
  const page = readyPages.find(item => item > shownPage) ?? readyPages[0];
  return {kind: 'nextEdits', page, label: 'Next edits', spoken: `Next page with edits: ${page + 1}`};
}

function planButton({count, cleanup, editsOn}: FooterFacts['plan']): FooterButton | null {
  if (count === 0) {
    return null;
  }
  if (editsOn !== null) {
    return goTo(editsOn);
  }
  return {kind: 'applyPlan', label: 'Apply', busyLabel: APPLYING, spoken: cleanup ? 'Apply clean up' : `Apply ${plural(count, 'change')}`};
}

/** `primary` is the black button, `secondary` the outlined one before it. */
export function footerButtons(facts: FooterFacts): {primary: FooterButton | null; secondary: FooterButton | null} {
  const {tab, files, indexStale, filesBusy, readyPages, readyCount, shownPage} = facts;
  switch (tab) {
    case 'thinking':
      return {primary: null, secondary: null};
    case 'settings':
      return {primary: planButton(facts.plan), secondary: null};
    case 'files':
      return {primary: files.length > 0 || indexStale || filesBusy ? updateFiles(facts) : null, secondary: null};
    case 'review':
      return {
        primary: reviewButton(facts),
        // Apply works page by page; all pages at once is the quieter second action.
        secondary: readyPages.some(page => page !== shownPage)
          ? {kind: 'applyAll', label: 'Apply all', spoken: `Apply all ${plural(readyCount, 'edit')}`}
          : null,
      };
  }
}
