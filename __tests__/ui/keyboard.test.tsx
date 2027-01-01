// What Manuscript does for a keyboard: a screen typed on stays above it, and y and z change places on a
// Bluetooth one (technical-design-typing-screen.md §11).
import React from 'react';
import {Keyboard, NativeModules, Text, TextInput, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {DEFAULT_PLUGIN_SETTINGS, type PluginSettings} from '../../src/domain/settingsModel';

let mockStored: PluginSettings = DEFAULT_PLUGIN_SETTINGS;
jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
jest.mock('../../src/actions/problemReport', () => ({writeProblemReport: jest.fn()}));
jest.mock('../../src/storage/settingsFile', () => ({
  getSettings: () => mockStored,
  updateSettings: (update: (settings: PluginSettings) => PluginSettings) => {
    mockStored = update(mockStored);
  },
}));
const swapYAndZ = jest.fn(async () => undefined);
NativeModules.HardwareKeys = {swapYAndZ};
const ScreenFrame = require('../../src/ui/ScreenFrame').default;
const TextField = require('../../src/ui/TextField').default;
const KeyboardSettings = require('../../src/screens/manuscript/settings/KeyboardSettings').default;

let tree: renderer.ReactTestRenderer;
const draw = (element: React.ReactElement) =>
  act(() => {
    tree = renderer.create(element);
  });
beforeEach(() => {
  mockStored = DEFAULT_PLUGIN_SETTINGS;
  swapYAndZ.mockClear();
});
afterEach(() => {
  act(() => tree.unmount());
  jest.restoreAllMocks();
});

describe('a screen typed on', () => {
  const listeners: Record<string, (event?: object) => void> = {};
  /** The window: 1000 high, unless the system makes it smaller. */
  let high = 1000;
  const free = () => [tree.root.findAll(node => node.type === View)[0].props.style].flat().find(style => style?.paddingBottom !== undefined)?.paddingBottom;
  beforeEach(() => {
    high = 1000;
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, listener: () => void) => {
      listeners[name] = listener;
      return {remove: () => delete listeners[name]};
    }) as never);
    jest
      .spyOn(View.prototype as never, 'measureInWindow' as never)
      .mockImplementation(((done: (...at: number[]) => void) => done(0, 0, 800, high)) as never);
  });

  it('keeps room for a bar nobody reports, and follows a higher keyboard', () => {
    draw(<ScreenFrame title="Page 1" aboveKeyboard children={<Text>a</Text>} />);
    expect(free()).toBe(60);
    act(() => listeners.keyboardDidShow({endCoordinates: {screenY: 600}}));
    expect(free()).toBe(400);
    act(() => listeners.keyboardDidHide());
    expect(free()).toBe(60);
  });

  it('takes nothing off twice when the system makes the window smaller', () => {
    draw(<ScreenFrame title="Page 1" aboveKeyboard children={<Text>a</Text>} />);
    act(() => listeners.keyboardDidShow({endCoordinates: {screenY: 600}}));
    high = 600;
    act(() => tree.root.findAll(node => node.type === View)[0].props.onLayout({nativeEvent: {layout: {height: 600}}}));
    expect(free()).toBe(60);
  });

  it('leaves other screens alone', () => {
    draw(<ScreenFrame title="Review" children={<Text>a</Text>} />);
    expect(free()).toBe(0);
    expect(listeners.keyboardDidShow).toBeUndefined();
  });
});

describe('y and z', () => {
  it('change places in a field entered after the switch was ticked', () => {
    const onFocus = jest.fn();
    const enter = () => {
      draw(<TextField onFocus={onFocus} />);
      act(() => tree.root.findByType(TextInput).props.onFocus({nativeEvent: {target: 7}}));
    };
    enter();
    expect(swapYAndZ).toHaveBeenLastCalledWith(7, false);
    act(() => tree.unmount());
    draw(<KeyboardSettings />);
    act(() => tree.root.findAll(node => node.props.label === 'Swap y and z')[0].props.onChange(true));
    act(() => tree.unmount());
    enter();
    expect(swapYAndZ).toHaveBeenLastCalledWith(7, true);
    expect(onFocus).toHaveBeenCalledTimes(2);
  });
});
