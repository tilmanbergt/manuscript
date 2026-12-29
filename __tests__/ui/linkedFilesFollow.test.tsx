import React from 'react';
import renderer, {act} from 'react-test-renderer';

jest.mock('sn-plugin-lib', () => ({PluginCommAPI: {}, PluginFileAPI: {}, PluginNoteAPI: {}, PluginManager: {}}));
jest.mock('react-native-fs', () => ({}));
let mockLinked: unknown = null;
const mockRead = jest.fn(async () => mockLinked);
const mockWrite = jest.fn(async () => ({kind: 'written', written: ['Essay.txt'], unchanged: [], skipped: [], warnings: [], index: false}));
jest.mock('../../src/actions/linkedFiles', () => ({
  ...jest.requireActual('../../src/actions/linkedFiles'),
  readLinkedNote: () => mockRead(),
  writeLinkedFiles: () => mockWrite(),
}));

import {DEFAULT_PLUGIN_SETTINGS} from '../../src/domain/settingsModel';
import {getSettings, updateSettings} from '../../src/storage/settingsFile';
import {useLinkedFiles, type LinkedFiles} from '../../src/screens/manuscript/useLinkedFiles';

const INFO = {notePath: '/n.note', pageCount: 2, currentPage: 0} as never;

async function mount(): Promise<{current: () => LinkedFiles}> {
  let hook!: LinkedFiles;
  function Probe(): null {
    hook = useLinkedFiles(INFO, true);
    return null;
  }
  await act(async () => {
    renderer.create(<Probe />);
  });
  return {current: () => hook};
}

/** Every change of the note's text ends in `follow` (technical-design-note-model.md, R9). */
describe('the linked file after a change of the note', () => {
  beforeEach(() => {
    // The settings file is written after a pause: never here.
    jest.useFakeTimers();
    jest.clearAllMocks();
    updateSettings(() => DEFAULT_PLUGIN_SETTINGS);
  });
  afterEach(() => jest.useRealTimers());

  it('is written while the setting is on, and only compared when it is off', async () => {
    mockLinked = {files: [], folder: null};
    const hook = await mount();
    await act(async () => hook.current().follow());
    expect(mockWrite).toHaveBeenCalledTimes(1);

    await act(async () => hook.current().setAlsoUpdate(false));
    mockRead.mockClear();
    await act(async () => hook.current().follow());
    expect(mockWrite).toHaveBeenCalledTimes(1);
    expect(mockRead).toHaveBeenCalledTimes(1);
  });

  it('is still left alone when the card opens again with the setting off', async () => {
    mockLinked = {files: [], folder: null};
    const before = await mount();
    expect(before.current().alsoUpdate).toBe(true);
    await act(async () => before.current().setAlsoUpdate(false));
    expect(getSettings().linkedFiles.alsoUpdate).toBe(false);
    const after = await mount();
    expect(after.current().alsoUpdate).toBe(false);
    await act(async () => after.current().follow());
    expect(mockWrite).not.toHaveBeenCalled();
  });

  it('is written once more for changes made while it was being written', async () => {
    mockLinked = {files: [], folder: null};
    const hook = await mount();
    let finish: () => void = () => undefined;
    mockWrite.mockImplementationOnce(() => new Promise(resolve => (finish = () => resolve({kind: 'written', written: ['Essay.txt'], unchanged: [], skipped: [], warnings: [], index: false}))));
    await act(async () => hook.current().follow());
    await act(async () => hook.current().follow());
    await act(async () => hook.current().follow());
    expect(mockWrite).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(mockWrite).toHaveBeenCalledTimes(2);
  });

  it('is not written for a note without linked files', async () => {
    mockLinked = null;
    const hook = await mount();
    await act(async () => hook.current().follow());
    expect(mockWrite).not.toHaveBeenCalled();
  });
});
