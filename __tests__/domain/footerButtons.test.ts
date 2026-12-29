import {footerButtons, MAX_LABEL, type FooterFacts} from '../../src/domain/footerButtons';

const facts = (more: Partial<FooterFacts> = {}): FooterFacts => ({
  tab: 'review',
  shownPage: 3,
  readyPages: [],
  readyCount: 0,
  files: [],
  indexStale: false,
  added: false,
  filesBusy: false,
  plan: {count: 0, cleanup: false, editsOn: null},
  ...more,
});
const essay = {name: 'A very long name of an essay.txt', changedBlocks: 3, isNew: false};
const labels = (more: Partial<FooterFacts>) => {
  const {primary, secondary} = footerButtons(facts(more));
  return [secondary?.label ?? null, primary?.label ?? null];
};
const spoken = (more: Partial<FooterFacts>) => footerButtons(facts(more)).primary?.spoken;

const CASES: Partial<FooterFacts>[] = [
  {readyPages: [3], readyCount: 2},
  {readyPages: [3, 11], readyCount: 9},
  {readyPages: [1, 11], readyCount: 9},
  {readyPages: [1], readyCount: 9},
  {readyCount: 2},
  {files: [essay]},
  {files: [essay, essay]},
  {indexStale: true},
  {tab: 'files', filesBusy: true},
  {tab: 'settings', plan: {count: 5, cleanup: false, editsOn: null}},
  {tab: 'settings', plan: {count: 1, cleanup: true, editsOn: 122}},
];

describe('the buttons at the bottom of the Manuscript card', () => {
  it('Review: the page shown, else the next page with edits, all pages as the second button', () => {
    expect(labels({readyPages: [3], readyCount: 2})).toEqual([null, 'Apply page']);
    expect(labels({readyPages: [3, 11], readyCount: 9})).toEqual(['Apply all', 'Apply page']);
    expect(footerButtons(facts({readyPages: [1, 11], readyCount: 9})).primary).toMatchObject({kind: 'nextEdits', page: 11, label: 'Next edits'});
    expect(footerButtons(facts({readyPages: [1], readyCount: 9})).primary).toMatchObject({kind: 'nextEdits', page: 1});
    expect(labels({readyCount: 2})).toEqual([null, 'Apply']);
  });

  it('Review: the linked files only when no edits wait, nothing once files were added', () => {
    expect(labels({files: [essay]})).toEqual([null, 'Update file']);
    expect(labels({files: [essay, essay]})).toEqual([null, 'Update files']);
    expect(labels({indexStale: true})).toEqual([null, 'Update file']);
    expect(labels({files: [essay], readyPages: [3], readyCount: 1})).toEqual([null, 'Apply page']);
    expect(labels({files: [essay], added: true})).toEqual([null, null]);
    expect(labels({})).toEqual([null, null]);
  });

  it('the other tabs', () => {
    expect(labels({tab: 'files', filesBusy: true})).toEqual([null, 'Update file']);
    expect(labels({tab: 'files', readyPages: [3], readyCount: 1})).toEqual([null, null]);
    expect(labels({tab: 'thinking', files: [essay]})).toEqual([null, null]);
    expect(labels({tab: 'settings'})).toEqual([null, null]);
    expect(labels({tab: 'settings', plan: {count: 5, cleanup: false, editsOn: null}})).toEqual([null, 'Apply']);
    expect(labels({tab: 'settings', plan: {count: 5, cleanup: false, editsOn: 2}})).toEqual([null, 'Go to page 3']);
  });

  it('says the details to screen readers', () => {
    expect(spoken({files: [essay]})).toBe('Update A very long name of an essay.txt, 3 changed blocks');
    expect(spoken({files: [{...essay, isNew: true}]})).toBe('Create A very long name of an essay.txt');
    expect(spoken({files: [essay, essay]})).toBe('Update 2 files');
    expect(spoken({indexStale: true})).toBe('Update index.txt');
    expect(spoken({readyPages: [3], readyCount: 2})).toBe('Apply page 4');
    expect(spoken({tab: 'settings', plan: {count: 1, cleanup: true, editsOn: null}})).toBe('Apply clean up');
  });

  it('keeps every label short, so the button stays on the screen', () => {
    for (const item of CASES) {
      const {primary, secondary} = footerButtons(facts(item));
      expect(primary).not.toBeNull();
      for (const label of [primary?.label, primary?.busyLabel, secondary?.label]) {
        expect((label ?? '').length).toBeLessThanOrEqual(MAX_LABEL);
        expect(label ?? '').not.toContain('.txt');
      }
    }
  });
});
