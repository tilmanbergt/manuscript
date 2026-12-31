import React from 'react';
import {Keyboard, Text, TextInput, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import TypingSheet from '../../src/ui/TypingSheet';
import {LINE_HEIGHT} from '../../src/ui/theme';

jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));

/** The sheet stands still and turns once (technical-design-typing-screen.md §4.2); ten lines high here. */
const LINE = LINE_HEIGHT.large;

describe('TypingSheet', () => {
  let tree: renderer.ReactTestRenderer;
  const onTurned = jest.fn();
  const draw = (text: string, before: string[] = []) => {
    act(() => {
      tree = renderer.create(<TypingSheet text={text} before={before} name="Text" onChangeText={jest.fn()} onTurned={onTurned} />);
    });
    const layouts = tree.root.findAll(node => node.type === View && !!node.props.onLayout);
    act(() => layouts[0].props.onLayout({nativeEvent: {layout: {height: 10 * LINE + 5}}}));
    act(() => layouts[1].props.onLayout({nativeEvent: {layout: {height: before.length * 2 * LINE}}}));
  };
  const field = () => tree.root.findByType(TextInput);
  const lines = (count: number) => act(() => field().props.onContentSizeChange({nativeEvent: {contentSize: {height: count * LINE}}}));
  const cursor = (at: number) => act(() => field().props.onSelectionChange({nativeEvent: {selection: {start: at, end: at}}}));
  const type = (text: string) => {
    act(() => field().props.onChangeText(text));
    cursor(text.length);
  };
  const top = () => tree.root.findAll(node => node.type === View).map(node => [node.props.style].flat().find(style => style && typeof style.top === 'number')?.top).find(value => value !== undefined) / -LINE + 0;
  const probe = () => tree.root.findAll(node => node.type === Text && !!node.props.onTextLayout)[0];
  const layProbe = (texts: string[]) => act(() => probe().props.onTextLayout({nativeEvent: {lines: texts.map(text => ({text}))}}));

  beforeEach(() => {
    jest.useFakeTimers();
    onTurned.mockClear();
  });
  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  it('stands still until the sheet is full, then turns once and tells what is above', () => {
    draw('a', ['Before.']);
    lines(1);
    expect(top()).toBe(0);
    type('a…');
    lines(8);
    expect(top()).toBe(0);
    lines(9);
    expect(top()).toBe(7);
    const typed = Array.from({length: 9}, (_, index) => `line ${index}\n`);
    layProbe(typed);
    expect(onTurned).toHaveBeenCalledWith(typed.slice(0, 5).join(''));
    expect(top()).toBe(7);
    expect(probe()).toBeUndefined();
  });

  it('comes back when the cursor goes up, once the keys rest', () => {
    draw('some long text');
    lines(30);
    expect(top()).toBeGreaterThan(15);
    cursor(3);
    cursor(2);
    expect(probe()).toBeUndefined();
    act(() => jest.advanceTimersByTime(300));
    layProbe(['so']);
    expect(top()).toBe(0);
  });

  it('keeps the cursor above the on-screen keyboard', () => {
    const listeners: Record<string, (event: object) => void> = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, listener: () => void) => {
      listeners[name] = listener;
      return {remove: jest.fn()};
    }) as never);
    draw('text');
    lines(5);
    expect(top()).toBe(0);
    jest.spyOn(View.prototype as never, 'measureInWindow' as never).mockImplementation(((done: (...at: number[]) => void) => done(0, 100, 500, 10 * LINE)) as never);
    act(() => listeners.keyboardDidShow({endCoordinates: {screenY: 100 + 4 * LINE}}));
    expect(top()).toBeGreaterThan(0);
  });
});
