import {writeChange} from '../../src/actions/note/changeNote';
import {checkOutlineChange, outlineChange} from '../../src/actions/outlineChange';
import {clearNotesForTests, openNoteSession} from '../../src/actions/note/noteStore';
import {scanTextBoxes} from '../../src/actions/textboxScan';
import {buildOutline, type OutlineBlock} from '../../src/domain/outlineModel';
import {plannedOrder, type PlannedChange} from '../../src/domain/outlinePlan';
import {getSettings} from '../../src/storage/settingsFile';
import {box, noteNow, NOTE_PATH, setNote, state, stroke, textsNow} from './fakeNote';

jest.mock('sn-plugin-lib', () => require('./fakeNote').fakeSdk);
jest.mock('react-native-fs', () => require('./fakeNote').fakeFs);
jest.mock('../../src/utils/pause', () => ({pause: async () => undefined}));

const pagesRead = () => [...new Set(state.calls.filter(call => call.startsWith('getElements')).map(call => Number(call.split(' ')[1])))];

describe('planning on a note read before the card opened', () => {
  let close: () => void;
  let blocks: OutlineBlock[];

  beforeEach(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    clearNotesForTests();
    setNote(Array.from({length: 12}, (_, page) => [box(`# Heading ${page}`, 100), box(`Text ${page}.`, 300)]));
    const first = openNoteSession();
    const {items} = await scanTextBoxes({notePath: NOTE_PATH, currentPage: null, scope: 'wholeNote', config: getSettings().export.rules});
    blocks = buildOutline(items, {}, {});
    first();
    close = openNoteSession();
    state.calls = [];
  });
  afterEach(() => {
    close();
    jest.restoreAllMocks();
  });

  const rename = (): PlannedChange[] => [{kind: 'text', key: blocks[4].key, text: 'New name'}];

  it('reads only the pages the change is about, for the check and for the change', async () => {
    const plan = rename();
    const check = await checkOutlineChange(NOTE_PATH, blocks, plannedOrder(blocks, plan));
    expect(check.pages).toEqual([2]);
    expect(pagesRead()).toEqual([2]);
    await writeChange(outlineChange(NOTE_PATH, blocks, plan, check));
    expect(pagesRead()).toEqual([2]);
    expect(textsNow()).toContain('# New name');
  });

  it('sees what was written on such a page since', async () => {
    state.pages[2].push({...stroke(200, 900, 900, 500), numInPage: 3});
    const moved = plannedOrder(blocks, [{kind: 'aside', key: blocks[4].key}]);
    const check = await checkOutlineChange(NOTE_PATH, blocks, moved);
    expect(check.blockers.map(blocker => [blocker.page, blocker.kind])).toEqual([[2, 'handwriting']]);
  });

  it('refuses a change of a textbox that says something else by now', async () => {
    const plan = rename();
    const check = await checkOutlineChange(NOTE_PATH, blocks, plannedOrder(blocks, plan));
    close();
    state.pages[2][0].textBox.textContentFull = '# Written over';
    close = openNoteSession();
    const before = noteNow();
    await expect(writeChange(outlineChange(NOTE_PATH, blocks, plan, check))).rejects.toThrow('changed since');
    expect(noteNow()).toEqual(before);
  });
});
