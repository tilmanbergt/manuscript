import {readNote} from '../../src/actions/note/noteReader';
import {clearNotesForTests, openNoteSession} from '../../src/actions/note/noteStore';
import {isPartlyWritten, writeEdit} from '../../src/actions/note/noteWriter';
import * as settingsFile from '../../src/storage/settingsFile';
import {editOn, type NoteEdit} from '../../src/domain/note/edit';
import {SPLIT_SIGN} from '../../src/domain/paragraphMarks';
import {applyMarks, dropMarks, markedPages, tagMarkedPages} from './markActions';
import {cleanUp, linkSection, moveToThinking, newThinking, outlineChange, setStatus} from './actions';
import {essay, fullPages, linkedFile, longText, thinking, type ExampleNote} from './exampleNotes';
import {noteInMemory, noteNow, NOTE_PATH, PLUGIN_DIR, setNote, state, textsNow} from './fakeNote';

jest.mock('sn-plugin-lib', () => require('./fakeNote').fakeSdk);
jest.mock('react-native-fs', () => require('./fakeNote').fakeFs);
jest.mock('../../src/utils/pause', () => ({pause: async () => undefined}));

/** The one way into the note (technical-design-note-model.md §8, §13.3): its order, and what a failure leaves. */

type Case = [name: string, note: () => ExampleNote, action: () => Promise<string>];

const CASES: Case[] = [
  ['rename a heading', essay, () => outlineChange([{kind: 'text', key: '# The first steps', text: 'First steps'}])],
  ['rename under a title of the user', essay, () => outlineChange([{kind: 'text', key: 'Results', text: 'What we found'}])],
  ['a heading that grows and moves the page', fullPages, () => outlineChange([{kind: 'text', key: '# Short', text: 'A much longer heading that needs more than one line on this page, surely'}])],
  ['move to another page', essay, () => outlineChange([{kind: 'move', key: 'Later on.', before: 'What came out.'}])],
  ['move onto full pages', fullPages, () => outlineChange([{kind: 'move', key: 'Fourth.', before: 'First.'}])],
  ['set aside', essay, () => outlineChange([{kind: 'aside', key: 'It needs time.'}])],
  ['clean up', essay, () => cleanUp({kind: 'note'})],
  ['clean up full pages', fullPages, () => cleanUp({kind: 'note'})],
  ['clean up a linked file', linkedFile, () => cleanUp({kind: 'file', sourceId: 's-1'})],
  ['clean up long and cut paragraphs', longText, () => cleanUp({kind: 'note'})],
  ['a first status', essay, () => setStatus('It needs time.', 'review')],
  ['a new thinking page', thinking, () => moveToThinking('Nobody knows.', null)],
  ['onto a thinking page', thinking, () => moveToThinking('Everybody.', 1)],
  ['onto a new page of a thinking page', thinking, () => moveToThinking('Everybody.', 2)],
  ['an empty thinking page', essay, () => newThinking('Later on.')],
  ['link a section', thinking, () => linkSection('# The answer', 1)],
  ['apply a longer text', markedPages, () => marks([{page: 0, texts: {'One two three four.': 'One two three four. '.repeat(9)}, strokes: [0]}])],
  ['apply paragraph breaks', markedPages, () => marks([{page: 0, texts: {'One two three four.': `One${SPLIT_SIGN}# two three${SPLIT_SIGN}four.`}, strokes: [0]}])],
  ['apply a join', markedPages, () => marks([{page: 0, texts: {'Second paragraph.': 'Second paragraph. Third paragraph.', 'Third paragraph.': ''}, strokes: [1]}])],
  ['apply on two pages', markedPages, () =>
    marks([
      {page: 0, texts: {'One two three four.': 'One, two, three, four.'}, strokes: [0], insert: [{pen: 'between', text: 'In between.', above: 'Second paragraph.', below: 'Third paragraph.'}]},
      {page: 1, texts: {'Another page.': 'The other page.'}, strokes: [0], pens: ['instead']},
    ])],
  ['drop a tagged text', markedPages, () => tagMarkedPages().then(() => dropMarks(0, [1], ['between'], true))],
];

const marks = (pages: Parameters<typeof applyMarks>[0]) => tagMarkedPages().then(() => applyMarks(pages));

let close = () => undefined as void;

function start(note: () => ExampleNote): void {
  close();
  clearNotesForTests();
  const {pages, files} = note();
  setNote(pages, files);
  close = openNoteSession();
}

const letters = (texts: string[]) => texts.map(text => text.replace(/[\s#]/g, '')).join('');

/** The texts of `wanted` that `texts` holds fewer times. */
function missing(wanted: string[], texts: string[]): string[] {
  const left = [...texts];
  return wanted.filter(text => {
    const index = left.indexOf(text);
    left.splice(index, index < 0 ? 0 : 1);
    return index < 0;
  });
}

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('no text is lost, whichever step NOTE refuses or ignores', () => {
  it.each(CASES)('%s', async (_name, note, action) => {
    start(note);
    const before = textsNow();
    const noteBefore = noteNow();
    await action();
    const steps = state.changes;
    const after = textsNow();
    expect(steps).toBeGreaterThan(0);
    // What the action doesn't rewrite must be there in any case.
    const gone = missing(before, after);
    const staying = missing(before, gone);
    for (const failure of ['refuse', 'ignore'] as const) {
      for (let failAt = 1; failAt <= steps; failAt++) {
        const where = `${failure} step ${failAt} of ${steps}`;
        start(note);
        state.failAt = failAt;
        state.failure = failure;
        const message = await action().catch((error: Error) => `Refused: ${error.message}`);
        const now = textsNow();
        expect([where, ...missing(staying, now)]).toEqual([where]);
        expect([where, now.length >= Math.min(before.length, after.length)]).toEqual([where, true]);
        expect([where, letters(now).length >= Math.min(letters(before).length, letters(after).length)]).toEqual([where, true]);
        if (message.startsWith('Refused:') && !message.includes('only partly')) {
          expect([where, ...noteNow()]).toEqual([where, ...noteBefore]);
        }
        // What the plugin holds in memory is the note also after a failure.
        expect(await readNote(NOTE_PATH)).toEqual(noteInMemory());
      }
    }
  });
});

const changing = () => state.calls.filter(call => !call.startsWith('get'));

/** NOTE reads a page as it was for a while after a write (seen for the page open in it). */
describe('a page that shows a write late', () => {
  it.each(CASES)('%s: the same note, and no failure', async (_name, note, action) => {
    start(note);
    const message = await action();
    const wanted = noteNow();
    for (const late of [1, 3, 'save'] as const) {
      start(note);
      state.late = late;
      expect([late, await action()]).toEqual([late, message]);
      expect([late, ...noteNow()]).toEqual([late, ...wanted]);
      state.old.clear();
      expect(await readNote(NOTE_PATH)).toEqual(noteInMemory());
    }
  });

  it('says so, and offers no second try, when the new text never shows', async () => {
    start(markedPages);
    await tagMarkedPages();
    state.late = 1000;
    const pages = [{page: 0, texts: {'One two three four.': `One${SPLIT_SIGN}two three four.`}, strokes: [0]}];
    const error = await applyMarks(pages).catch((reason: Error) => reason);
    expect(error).toEqual(new Error("The new text isn't on page 1 yet. Look there before you apply it again, or it may be there twice."));
    expect(isPartlyWritten(error)).toBe(true);
  });
});

describe('the order of a write', () => {
  it('writes the new text before the old one goes, titles last', async () => {
    start(essay);
    await outlineChange([{kind: 'move', key: 'Later on.', before: 'What came out.'}]);
    const calls = changing();
    expect(calls[0]).toBe('save');
    expect(calls.findIndex(call => call.startsWith('insert'))).toBeLessThan(calls.findIndex(call => call.startsWith('delete')));
  });

  it('saves once for a new thinking page and once more for its link', async () => {
    start(essay);
    await moveToThinking('It needs time.', null);
    expect(state.calls.filter(call => call === 'save')).toHaveLength(2);
  });

  it('writes a backup before the first change when backups are on, and none otherwise', async () => {
    const backups = () => [...state.files.keys()].filter(path => path.startsWith(PLUGIN_DIR) && path.includes('backup'));
    start(essay);
    await outlineChange([{kind: 'text', key: '# The first steps', text: 'First steps'}]);
    expect(backups()).toEqual([]);
    jest.spyOn(settingsFile, 'loadSettings').mockResolvedValue({...settingsFile.getSettings(), backup: {beforeChanges: true}});
    start(essay);
    await outlineChange([{kind: 'text', key: '# The first steps', text: 'First steps'}]);
    expect(backups()).toHaveLength(1);
  });

  it('runs one edit after the other', async () => {
    start(essay);
    const pages = new Map((await readNote(NOTE_PATH)).entries());
    const change = (numInPage: number, text: string): NoteEdit => {
      const edit = editOn(pages, [], new Date());
      const element = pages.get(0)?.[numInPage - 1];
      edit.update({page: 0, numInPage, text: element?.textBox?.textContentFull ?? ''}, {userData: null, textBox: {textContentFull: text}});
      return edit.finish({reason: 'testing', own: null});
    };
    const boxes = (pages.get(0) ?? []).filter(element => element.type === 500);
    state.calls = [];
    await Promise.all([writeEdit(NOTE_PATH, change(boxes[0].numInPage, 'One')), writeEdit(NOTE_PATH, change(boxes[1].numInPage, 'Two'))]);
    expect(changing()).toEqual(['save', 'modify 0', 'save', 'modify 0']);
    expect(textsNow()).toEqual(expect.arrayContaining(['One', 'Two']));
  });

  it('refuses, with nothing changed, when a textbox is no longer as planned', async () => {
    start(essay);
    const pages = new Map((await readNote(NOTE_PATH)).entries());
    const element = pages.get(0)?.find(item => item.type === 500);
    const edit = editOn(pages, [0], new Date());
    edit.remove({page: 0, numInPage: element?.numInPage ?? 0, text: element?.textBox?.textContentFull ?? ''});
    state.pages[0].forEach(item => item.textBox && (item.textBox.textContentFull = 'Changed outside'));
    const before = noteNow();
    await expect(writeEdit(NOTE_PATH, edit.finish({reason: 'testing', own: null}))).rejects.toThrow('A textbox on page 1 changed since');
    expect(noteNow()).toEqual(before);
  });
});

describe('pages read again after a change', () => {
  /** Every page once when the outline is read; after that only pages the change touches. */
  it.each([
    ['a renamed heading', essay, () => outlineChange([{kind: 'text', key: '# The first steps', text: 'First steps'}]), [0]],
    ['a new thinking page', thinking, () => moveToThinking('Nobody knows.', null), null],
  ] as const)('%s', async (_name, note, action, only) => {
    start(note);
    const whole = await readNote(NOTE_PATH);
    state.calls = [];
    await action();
    const reads = state.calls.filter(call => call.startsWith('getElements')).map(call => Number(call.split(' ')[1]));
    if (only) {
      expect([...new Set(reads)]).toEqual(only);
    }
    expect(new Set(reads).size).toBeLessThan(whole.length + 1);
    expect(reads.length).toMatchSnapshot();
  });
});
