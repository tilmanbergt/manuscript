// Renders the Manuscript card's Files tab (src/screens/manuscript/files/FilesTab.tsx) for a note
// without linked files: Import a text file, Import a whole folder, Import from URL and Export DOCX
// open their sub-screens. And the linked files' list, which pages like every list.
import React from 'react';
import {Text} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import FilesSection from '../../src/screens/manuscript/files/FilesSection';
import FilesTab from '../../src/screens/manuscript/files/FilesTab';
import type {LinkedFiles} from '../../src/screens/manuscript/useLinkedFiles';

jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: () => undefined}));

function press(tree: renderer.ReactTestRenderer, label: string): void {
  const text = tree.root.findAll(node => node.type === Text && String(node.props.children).startsWith(label))[0];
  let node: ReactTestInstance | null = text;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  act(() => node?.props.onPress());
}

describe('Files tab', () => {
  it('offers Import and Export on a note without linked files', () => {
    const onImport = jest.fn();
    const onExport = jest.fn();
    const onImportUrl = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <FilesTab source={{note: null} as unknown as LinkedFiles} disabled={false} onImport={onImport} onImportUrl={onImportUrl} onExport={onExport} />,
      );
    });
    expect(JSON.stringify(tree.toJSON())).toContain('No linked files.');
    press(tree, 'Import a text file');
    press(tree, 'Import a whole folder');
    press(tree, 'Import from URL');
    press(tree, 'Export DOCX');
    expect(onImport.mock.calls).toEqual([[false], [true]]);
    expect(onImportUrl).toHaveBeenCalledTimes(1);
    expect(onExport).toHaveBeenCalledTimes(1);
  });
});

describe('Linked files list', () => {
  const file = (index: number) => ({
    record: {sourceId: `s${index}`, filePath: `/storage/emulated/0/Essays/File ${index}.txt`, importedAt: null, lastWrittenAt: null},
    state: 'inSync',
    hasDivider: true,
    diff: {differs: false, changedBlocks: 0},
    regeneration: {counts: {unchanged: 1}, crossings: []},
  });

  it('pages the files four at a time with the hidden count in the header', () => {
    const source = {note: {files: [1, 2, 3, 4, 5, 6].map(file), folder: null, orphans: 0}, warnings: [], busy: false} as unknown as LinkedFiles;
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<FilesSection source={source} />);
    });
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('Linked files · 6');
    expect(text).toContain('File 4.txt');
    expect(text).not.toContain('File 5.txt');
    expect(text).toContain('+2');
  });
});
