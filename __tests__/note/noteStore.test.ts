import {readdirSync, readFileSync} from 'fs';
import {join} from 'path';
import {readNote, readPages} from '../../src/actions/note/noteReader';
import {changeStamp, checkedPage, clearNotesForTests, heldNote, markReviewed, openNoteSession, reviewHolds} from '../../src/actions/note/noteStore';
import {findAgain} from '../../src/domain/note/model';
import {deletePageElements, readPageElements, saveNote} from '../../src/supernote/noteElements';
import {announced} from '../../src/supernote/noteWrites';
import {insertNotePages, insertTextboxesIntoFile, removeNotePages} from '../../src/supernote/noteTextInsertion';
import {textboxStyle} from '../../src/domain/textboxInsert';
import {essay} from './exampleNotes';
import {box, noteInMemory, NOTE_PATH, setNote, state} from './fakeNote';

jest.mock('sn-plugin-lib', () => require('./fakeNote').fakeSdk);
jest.mock('react-native-fs', () => require('./fakeNote').fakeFs);
jest.mock('../../src/utils/pause', () => ({pause: async () => undefined}));

const pagesRead = () => state.calls.filter(call => call.startsWith('getElements')).map(call => Number(call.split(' ')[1]));
const insert = {text: 'New.', rect: {left: 100, top: 1000, right: 1300, bottom: 1060}, style: textboxStyle(box('', 0).textBox)};

describe('the note in memory', () => {
  let close: () => void;
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    clearNotesForTests();
    setNote(essay().pages);
    close = openNoteSession();
  });
  afterEach(() => {
    close();
    jest.restoreAllMocks();
  });

  it('reads each page once while the card is open', async () => {
    await readNote(NOTE_PATH);
    await readNote(NOTE_PATH);
    expect(pagesRead()).toEqual([0, 1, 2]);
  });

  it('shares a reading on its way', async () => {
    await Promise.all([readNote(NOTE_PATH), readNote(NOTE_PATH), readPages(NOTE_PATH, [1])]);
    expect(pagesRead().sort()).toEqual([0, 1, 2]);
  });

  it('reads only the pages written since', async () => {
    await readNote(NOTE_PATH);
    state.calls = [];
    await insertTextboxesIntoFile(NOTE_PATH, 1, [insert]);
    expect(await readNote(NOTE_PATH)).toEqual(noteInMemory());
    expect(pagesRead()).toEqual([1]);
  });

  it('follows pages added and removed without reading the others', async () => {
    await readNote(NOTE_PATH);
    state.calls = [];
    await insertNotePages(NOTE_PATH, 1, 2);
    await removeNotePages(NOTE_PATH, [0]);
    expect(await readNote(NOTE_PATH)).toEqual(noteInMemory());
    expect(pagesRead()).toEqual([0, 1]);
  });

  it('trusts nothing after a page could not be added', async () => {
    await readNote(NOTE_PATH);
    state.calls = [];
    state.failAt = state.changes + 1;
    await expect(insertNotePages(NOTE_PATH, 1, 1)).rejects.toThrow();
    await readNote(NOTE_PATH);
    expect(pagesRead()).toEqual([0, 1, 2]);
  });

  it('does not keep a reading overtaken by a write', async () => {
    await readNote(NOTE_PATH);
    await deletePageElements(NOTE_PATH, 0, [3]);
    // Read before the next write, back only after it.
    const late = readPageElements(NOTE_PATH, 0);
    const reading = readPages(NOTE_PATH, [0]);
    await deletePageElements(NOTE_PATH, 0, [2]);
    await Promise.all([late, reading]);
    expect(await readNote(NOTE_PATH)).toEqual(noteInMemory());
  });

  it('reads a page changed in the open note again after it was saved', async () => {
    await readNote(NOTE_PATH);
    await announced('test', {kind: 'openNote', page: 2}, async () => undefined);
    // The file still holds the page as before the change.
    await readNote(NOTE_PATH);
    state.calls = [];
    state.pages[2].push({...box('Tagged.', 1200), numInPage: 7});
    await saveNote('testing');
    expect(await readNote(NOTE_PATH)).toEqual(noteInMemory());
    expect(pagesRead()).toEqual([2]);
  });

  it('checks every page again when the card opens again, and shows what it had until then', async () => {
    await readNote(NOTE_PATH);
    close();
    expect(checkedPage(NOTE_PATH, 0)).toBeNull();
    state.pages[1] = [];
    close = openNoteSession();
    expect(heldNote(NOTE_PATH, 3)).toHaveLength(3);
    state.calls = [];
    expect(await readNote(NOTE_PATH)).toEqual(noteInMemory());
    expect(pagesRead()).toEqual([0, 1, 2]);
  });

  it('never trusts memory with the card closed', async () => {
    close();
    await readNote(NOTE_PATH);
    state.pages[0] = [];
    expect(await readNote(NOTE_PATH)).toEqual(noteInMemory());
  });

  it('forgets where pages were when their number changed outside', async () => {
    await readNote(NOTE_PATH);
    expect(heldNote(NOTE_PATH, 4)).toBeNull();
    state.pages.unshift([]);
    expect(await readNote(NOTE_PATH)).toEqual(noteInMemory());
  });

  it('knows on which pages the Review has to look again', async () => {
    [0, 1].forEach(page => markReviewed(NOTE_PATH, page, changeStamp(NOTE_PATH, page)));
    await deletePageElements(NOTE_PATH, 1, [1]);
    expect([0, 1, 2].map(page => reviewHolds(NOTE_PATH, page))).toEqual([true, false, false]);
  });

  it('finds an element again under a new number, and not when it changed', async () => {
    const [before] = await readNote(NOTE_PATH);
    await insertTextboxesIntoFile(NOTE_PATH, 0, [insert]);
    const [after] = await readNote(NOTE_PATH);
    const text = before.find(element => element.textBox?.textContentFull === 'It needs time.')!;
    expect(findAgain(after, text)).toEqual({...text, numInPage: text.numInPage + 1});
    expect(findAgain(after, {...text, textBox: {...text.textBox!, textContentFull: 'Other.'}})).toBeUndefined();
  });
});

describe('changes to a note', () => {
  it('all say what they touched', () => {
    const dir = join(__dirname, '../../src/supernote');
    const writes =
      /Plugin(?:FileAPI|CommAPI|NoteAPI)\.(modifyElements|deleteElements|insertElements|replaceElements|insertNotePage|removeNotePage|modifyPageElements|deletePageElements|insertPageElements|modifyLassoText|insertText|insertImage|deleteLassoElements|saveCurrentNote)\(/;
    const silent = readdirSync(dir).flatMap(file => {
      const lines = readFileSync(join(dir, file), 'utf8').split('\n');
      return lines.flatMap((line, index) =>
        writes.test(line) && !/announced\(|onOpenPage\(/.test(lines.slice(Math.max(0, index - 5), index + 1).join('\n')) ? [`${file}:${index + 1}`] : [],
      );
    });
    expect(silent).toEqual([]);
  });
});
