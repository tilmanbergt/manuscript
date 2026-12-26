// Renders the Layout and Export tabs of the Manuscript card's Settings
// (src/screens/manuscript/settings/): a page-break switch and a margin are kept in the settings,
// Reset to defaults puts the layout back, and an invalid export rule is named and not saved.
import React from 'react';
import {Text, TextInput} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import {DEFAULT_PLUGIN_SETTINGS, type PluginSettings} from '../../src/domain/settingsModel';
import ExportSettings from '../../src/screens/manuscript/settings/ExportSettings';
import type {FontChoice} from '../../src/domain/fontChoices';
import LayoutSettings from '../../src/screens/manuscript/settings/LayoutSettings';
import type {LinkedFiles} from '../../src/screens/manuscript/useLinkedFiles';
import type {Outline} from '../../src/screens/manuscript/outline/useOutline';
import {useFontChoices, type FontChoicesState} from '../../src/screens/manuscript/settings/useFontChoices';

jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
let mockStored: PluginSettings = DEFAULT_PLUGIN_SETTINGS;
let mockUserFonts = ['Lato.ttf', 'Bad.ttf'];
jest.mock('../../src/actions/fontChoices', () => ({
  loadFontLists: async () => ({
    userFiles: mockUserFonts.map(name => ({name, size: 1, mtime: 1})),
    copyFiles: [],
    noteFonts: [],
  }),
  isFontMeasurable: async (path: string) => !path.includes('Bad'),
  installAndika: async () => {
    mockUserFonts = [...mockUserFonts, 'Andika-Regular.ttf'];
    return 'copied';
  },
}));
jest.mock('../../src/storage/settingsFile', () => ({
  getSettings: () => mockStored,
  updateSettings: (update: (settings: PluginSettings) => PluginSettings) => {
    mockStored = update(mockStored);
    return mockStored;
  },
}));

const OUTLINE = {blocks: [], plan: [], loading: false, busy: false, load: jest.fn(), clear: jest.fn()} as unknown as Outline;
const SOURCE = {busy: false, restoreTitles: jest.fn()} as unknown as LinkedFiles;

function pressText(tree: renderer.ReactTestRenderer, label: string): void {
  const text = tree.root.findAll(node => node.type === Text && node.props.children === label)[0];
  let node: ReactTestInstance | null = text;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  act(() => node?.props.onPress());
}

function pressBox(tree: renderer.ReactTestRenderer, label: string): void {
  act(() => tree.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0].props.onPress());
}

function typeInto(tree: renderer.ReactTestRenderer, label: string, value: string): void {
  const input = tree.root.find(node => node.type === TextInput && node.props.accessibilityLabel === label);
  act(() => input.props.onChangeText(value));
}

beforeEach(() => {
  mockStored = DEFAULT_PLUGIN_SETTINGS;
  mockUserFonts = ['Lato.ttf', 'Bad.ttf'];
});

/** Lets the font lists load and every font be checked. */
async function settle(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe('Settings → Layout', () => {
  it('keeps a page break, a margin and a font size, and resets them', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<LayoutSettings outline={OUTLINE} source={SOURCE} />);
    });
    await settle();
    pressBox(tree, 'New page before ##');
    pressBox(tree, 'NOTE title for ###');
    typeInto(tree, 'Bottom', '500');
    typeInto(tree, '# size', '60');
    expect(mockStored.layout.breakBefore).toEqual([2]);
    expect(mockStored.outline.titleLevels).toContain(3);
    expect(mockStored.layout.margins.bottom).toBe(500);
    expect(mockStored.import.structure.heading1.fontSize).toBe(60);
    typeInto(tree, 'Before headings', '60');
    expect(mockStored.layout.headingGap).toBe(60);
    pressText(tree, 'Reset to defaults');
    expect(mockStored.layout).toEqual(DEFAULT_PLUGIN_SETTINGS.layout);
    expect(mockStored.import.structure).toEqual(DEFAULT_PLUGIN_SETTINGS.import.structure);
    // The titled levels aren't part of the layout: Reset leaves them.
    expect(mockStored.outline.titleLevels).toContain(3);
  });

  it('keeps the choice of Clean up to put the titles right, and the default level reads the outline again', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<LayoutSettings outline={OUTLINE} source={SOURCE} />);
    });
    await settle();
    pressBox(tree, 'Put the NOTE titles right on every page');
    expect(mockStored.outline.cleanupTitles).toBe(false);
    pressBox(tree, '##');
    expect(OUTLINE.clear).toHaveBeenCalled();
    expect(mockStored.outline).toMatchObject({defaultHeadingLevel: 2});
  });
});

describe('Settings → Layout → Font for text', () => {
  const LATO = '/storage/emulated/0/MyStyle/fonts/Lato.ttf';
  const BAD = '/storage/emulated/0/MyStyle/fonts/Bad.ttf';
  const ANDIKA = '/storage/emulated/0/MyStyle/fonts/Andika-Regular.ttf';

  function Probe({onState}: {onState: (state: FontChoicesState) => void}): null {
    const [chosen, setChosen] = React.useState(mockStored.import.structure.fontPath);
    onState(
      useFontChoices(chosen, path => {
        mockStored = {...mockStored, import: {...mockStored.import, structure: {...mockStored.import.structure, fontPath: path}}};
        setChosen(path);
      }),
    );
    return null;
  }

  it('chooses a font that loads, never one that doesn\'t, and Install chooses Andika', async () => {
    let state!: FontChoicesState;
    await act(async () => {
      renderer.create(<Probe onState={next => (state = next)} />);
    });
    await settle();
    const byPath = (path: string) => state.choices.find(choice => choice.path === path) as FontChoice;
    expect(byPath(LATO).measurable).toBe(true);
    expect(byPath(BAD).measurable).toBe(false);
    act(() => state.choose(byPath(BAD)));
    expect(mockStored.import.structure.fontPath).toBe('/system/fonts/DroidSansFallbackFull.ttf');
    act(() => state.choose(byPath(LATO)));
    expect(mockStored.import.structure.fontPath).toBe(LATO);
    expect(byPath(ANDIKA).installed).toBe(false);
    await act(async () => state.install());
    await settle();
    expect(mockStored.import.structure.fontPath).toBe(ANDIKA);
    expect(byPath(ANDIKA)).toMatchObject({installed: true, measurable: true});
    expect(state.status).toBe('Andika installed and chosen for text. Existing pages change with Clean up layout.');
  });
});

describe('Settings → Export', () => {
  it('saves valid rules and names an invalid one', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ExportSettings />);
    });
    const inputs = tree.root.findAll(node => node.type === TextInput && node.props.accessibilityLabel === 'Min size');
    act(() => inputs[2].props.onChangeText('999'));
    expect(mockStored.export.rules).toEqual(DEFAULT_PLUGIN_SETTINGS.export.rules);
    expect(JSON.stringify(tree.toJSON())).toContain('The last valid rules are still used.');
    act(() => inputs[2].props.onChangeText('0'));
    act(() => inputs[0].props.onChangeText('20'));
    expect(mockStored.export.rules.paragraph.minFontSize).toBe(20);
  });
});
