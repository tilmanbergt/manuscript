import {cleanUp, linkSection, moveToThinking, newThinking, outlineChange, restore, setStatus, updateFiles} from './actions';
import {copies, essay, FILE_PATH, fullPages, layered, linkedFile, longText, oddities, thinking, written, type ExampleNote} from './exampleNotes';
import {readNote} from '../../src/actions/note/noteReader';
import {clearNotesForTests, openNoteSession} from '../../src/actions/note/noteStore';
import {noteInMemory, noteNow, NOTE_PATH, setNote, state} from './fakeNote';

jest.mock('sn-plugin-lib', () => require('./fakeNote').fakeSdk);
jest.mock('react-native-fs', () => require('./fakeNote').fakeFs);

/**
 * What the card's actions make of a note (technical-design-note-model.md §13.2): the whole note and
 * the linked file after each one. Recorded from the code before the note model; a difference is
 * either a mistake or wanted, and then it is explained in the design (§18).
 */

type Case = [name: string, note: () => ExampleNote, action: () => Promise<string>];

const CASES: Case[] = [
  ['rename a heading', essay, () => outlineChange([{kind: 'text', key: '# The first steps', text: 'First steps'}])],
  ['rename a heading under a title of the user', essay, () => outlineChange([{kind: 'text', key: 'Results', text: 'What we found'}])],
  ['rename a heading that grows and moves the page', fullPages, () => outlineChange([{kind: 'text', key: '# Short', text: 'A much longer heading that needs more than one line on this page, surely'}])],
  ['change a level', essay, () => outlineChange([{kind: 'level', key: '## Methods', level: 3, withSubheadings: false}])],
  ['change a level with its subheadings', essay, () => outlineChange([{kind: 'level', key: '# The first steps', level: 2, withSubheadings: true}])],
  ['make a heading of a paragraph', essay, () => outlineChange([{kind: 'level', key: 'It needs time.', level: 1, withSubheadings: false}])],
  ['make a paragraph of a heading', essay, () => outlineChange([{kind: 'level', key: '## Methods', level: 0, withSubheadings: false}])],
  ['rename and change the level together', essay, () =>
    outlineChange([
      {kind: 'text', key: '## Methods', text: 'Ways'},
      {kind: 'level', key: '## Methods', level: 1, withSubheadings: false},
    ])],
  ['rename a thinking page', thinking, () => outlineChange([{kind: 'text', key: 'T1 · The question', text: 'Who?'}])],
  ['rename a section a thinking page links to', thinking, () => outlineChange([{kind: 'text', key: '# The question', text: 'The real question'}])],
  ['rename a heading beside handwriting', written, () => outlineChange([{kind: 'text', key: '# Drawn', text: 'Sketched'}])],
  ['move a paragraph on its page', essay, () => outlineChange([{kind: 'move', key: 'It needs time.', before: 'A will grows slowly.'}])],
  ['move a paragraph to another page', essay, () => outlineChange([{kind: 'move', key: 'Later on.', before: 'What came out.'}])],
  ['move a paragraph to the end', essay, () => outlineChange([{kind: 'move', key: 'A will grows slowly.', before: 'end'}])],
  ['move onto full pages', fullPages, () => outlineChange([{kind: 'move', key: 'Fourth.', before: 'First.'}])],
  ['move beside handwriting', written, () => outlineChange([{kind: 'move', key: 'Without ink.', before: 'Beside a sketch.'}])],
  ['move one of two equal texts', oddities, () => outlineChange([{kind: 'move', key: 'The same.', before: 'Last.'}])],
  ['move a textbox beside its copy', copies, () => outlineChange([{kind: 'move', key: 'Last.', before: 'Between.'}])],
  ['move with a textbox on another layer', layered, () => outlineChange([{kind: 'move', key: 'Last.', before: 'On the main layer.'}])],
  ['delete one of two copies', copies, () => outlineChange([{kind: 'delete', key: 'The first one.'}])],
  ['set the first paragraph aside', essay, () => outlineChange([{kind: 'aside', key: 'It needs time.'}])],
  ['set a section aside', thinking, () => outlineChange([{kind: 'aside', key: '# The answer'}])],
  ['delete a section', essay, () => outlineChange([{kind: 'delete', key: '## Methods'}])],
  ['several changes in one', essay, () =>
    outlineChange([
      {kind: 'text', key: '# The first steps', text: 'Start'},
      {kind: 'move', key: 'It needs time.', before: 'How it was done.'},
      {kind: 'aside', key: 'What came out.'},
      {kind: 'delete', key: 'The rest.'},
    ])],
  ['clean up the note', essay, () => cleanUp({kind: 'note'})],
  ['clean up full pages', fullPages, () => cleanUp({kind: 'note'})],
  ['clean up odd textboxes', oddities, () => cleanUp({kind: 'note'})],
  ['clean up copied textboxes', copies, () => cleanUp({kind: 'note'})],
  ['clean up with a textbox on another layer', layered, () => cleanUp({kind: 'note'})],
  ['clean up beside handwriting', written, () => cleanUp({kind: 'note'})],
  ['clean up thinking pages', thinking, () => cleanUp({kind: 'note'})],
  ['clean up long and cut paragraphs', longText, () => cleanUp({kind: 'note'})],
  ['clean up a linked file', linkedFile, () => cleanUp({kind: 'file', sourceId: 's-1'})],
  ['a first status', essay, () => setStatus('It needs time.', 'review')],
  ['a status on a tagged paragraph', essay, () => setStatus('Later on.', 'final')],
  ['restore the titles', essay, restore],
  ['restore titles and links', thinking, restore],
  ['a new thinking page from a paragraph', thinking, () => moveToThinking('Nobody knows.', null)],
  ['the first thinking page', essay, () => moveToThinking('It needs time.', null)],
  ['a new empty thinking page', essay, () => newThinking('Later on.')],
  ['a paragraph onto a thinking page', thinking, () => moveToThinking('Everybody.', 1)],
  ['a paragraph onto a thinking page with handwriting', thinking, () => moveToThinking('Everybody.', 2)],
  ['link a section', thinking, () => linkSection('# The answer', 1)],
  ['rename a heading of a linked file', linkedFile, () => outlineChange([{kind: 'text', key: '## Part two', text: 'Part 2'}])],
  ['move a paragraph of a linked file', linkedFile, () => outlineChange([{kind: 'move', key: 'Added by hand.', before: 'First paragraph.'}])],
];

describe('recorded actions', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  const record = async (note: () => ExampleNote, action: () => Promise<string>) => {
    clearNotesForTests();
    const {pages, files} = note();
    setNote(pages, files);
    const close = openNoteSession();
    const message = await action().catch((error: Error) => `Refused: ${error.message}`);
    const after = noteNow();
    const filesText = files ? [await updateFiles(), state.files.get(FILE_PATH)] : [];
    // What the plugin holds in memory is what is on the note, without reading it again.
    expect(await readNote(NOTE_PATH)).toEqual(noteInMemory());
    close();
    return [message, ...after, ...filesText].join('\n');
  };

  it.each(CASES)('%s', async (_name, note, action) => {
    expect(await record(note, action)).toMatchSnapshot();
  });
});
