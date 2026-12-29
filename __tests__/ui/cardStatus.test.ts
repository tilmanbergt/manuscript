jest.mock('sn-plugin-lib', () => ({PluginCommAPI: {}, PluginFileAPI: {}, PluginNoteAPI: {}, PluginManager: {}}));
jest.mock('react-native-fs', () => ({}));

import {fileNotices, joined, messageOf} from '../../src/screens/manuscript/cardStatus';
import type {LinkedFiles} from '../../src/screens/manuscript/useLinkedFiles';

const file = (name: string, changedBlocks: number, state = 'changedHere') => ({record: {filePath: `/docs/${name}`}, diff: {differs: true, changedBlocks}, state});
const source = (more: object, note: object = {}) =>
  ({toWrite: [], indexStale: false, busy: false, finding: false, note: {files: [], crossings: 0, folder: null, ...note}, ...more}) as unknown as LinkedFiles;

describe('two messages as one', () => {
  it('has both texts, the graver kind, the action, and forgets both', () => {
    const [own, files] = [jest.fn(), jest.fn()];
    const action = {label: 'Try again', onPress: jest.fn()};
    const message = joined(
      messageOf({status: {kind: 'result', text: '1 change applied.'}, clearStatus: own}),
      messageOf({status: {kind: 'error', text: 'Essay.txt not written.', action}, clearStatus: files}),
    );
    expect(message?.status).toEqual({kind: 'error', text: '1 change applied. Essay.txt not written.', action});
    message?.forget();
    expect(own).toHaveBeenCalledTimes(1);
    expect(files).toHaveBeenCalledTimes(1);
  });

  it('is the one there is, or none', () => {
    const only = messageOf({status: {kind: 'result', text: 'Done.'}, clearStatus: jest.fn()});
    expect(joined(only, null)).toBe(only);
    expect(joined(null, only)).toBe(only);
    expect(joined(null, messageOf({status: null, clearStatus: jest.fn()}))).toBeNull();
  });
});

describe('notices about the linked files', () => {
  it('names what Update file would write, but not while it writes or edits wait', () => {
    const toWrite = [file('Essay.txt', 3), file('Notes.txt', 1)];
    expect(fileNotices(source({toWrite}), 0)).toEqual(['Not in the file yet: Essay.txt, 3 changed blocks · Notes.txt, 1 changed block.']);
    expect(fileNotices(source({toWrite}), 2)).toEqual([]);
    expect(fileNotices(source({toWrite, busy: true}), 0)).toEqual([]);
    expect(fileNotices(source({toWrite, finding: true}), 0)).toEqual([]);
  });

  it('text under another file’s title comes first, also while edits wait', () => {
    expect(fileNotices(source({}, {crossings: 2}), 2)).toEqual(["2 blocks under another file's title: Update file asks whether to move them."]);
  });

  it('new files in the folder and an index changed outside', () => {
    const folder = {name: 'Book', newFiles: ['a.txt', 'b.txt'], index: 'changedOutside'};
    expect(fileNotices(source({}, {folder}), 0)).toEqual(['2 new files in Book: Files → Add.', 'index.txt was changed in Obsidian: Files → Rewrite index.txt.']);
  });

  it('nothing without linked files', () => {
    expect(fileNotices(source({note: null}), 0)).toEqual([]);
  });
});
