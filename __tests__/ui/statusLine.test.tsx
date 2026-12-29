import React from 'react';
import {StyleSheet, Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
jest.mock('sn-plugin-lib', () => ({PluginCommAPI: {}, PluginFileAPI: {}, PluginNoteAPI: {}, PluginManager: {}}));
jest.mock('react-native-fs', () => ({}));

import type {FrameStatus} from '../../src/ui/frameStatus';
import ScreenFrame from '../../src/ui/ScreenFrame';
import StatusLine, {RESULT_SHOWN_MS} from '../../src/ui/StatusLine';

let tree: renderer.ReactTestRenderer;
const onDismiss = jest.fn();
const show = (status: Partial<FrameStatus>, inset?: number) => {
  const line = <StatusLine status={{kind: 'result', text: '3 changes applied.', onDismiss, ...status}} inset={inset} />;
  act(() => {
    if (tree) {
      tree.update(line);
    } else {
      tree = renderer.create(line);
    }
  });
};
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));

describe('the status line', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    tree = undefined as never;
  });
  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  it('puts a result away by itself, a notice and an error never', () => {
    show({});
    wait(RESULT_SHOWN_MS - 1);
    expect(onDismiss).not.toHaveBeenCalled();
    wait(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    show({kind: 'notice'});
    show({kind: 'error'});
    wait(RESULT_SHOWN_MS * 10);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('gives a new text its full time, and leaves nothing waiting when it goes', () => {
    show({});
    wait(RESULT_SHOWN_MS - 1);
    show({text: '3 changes applied. Essay.txt updated.'});
    wait(RESULT_SHOWN_MS - 1);
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => tree.unmount());
    wait(RESULT_SHOWN_MS);
    expect(onDismiss).not.toHaveBeenCalled();
    tree = undefined as never;
    show({});
  });

  it('leaves an open panel free, and has × only when it can be put away', () => {
    show({kind: 'error', action: {label: 'Try again', onPress: jest.fn()}}, 300);
    const [line] = tree.root.findAll(node => StyleSheet.flatten(node.props.style)?.position === 'absolute');
    expect(StyleSheet.flatten(line.props.style).right).toBe(300);
    const buttons = () => tree.root.findAll(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === 'Dismiss the message');
    act(() => buttons()[0].props.onPress());
    expect(onDismiss).toHaveBeenCalledTimes(1);
    show({kind: 'error', onDismiss: undefined});
    expect(buttons()).toHaveLength(0);
  });

  it('is separate from progress and hint, which share the bottom row', () => {
    const frame = (progress: string | null) => (
      <ScreenFrame title="T" status={{kind: 'error', text: 'Refused.'}} progress={progress} hint="A hint">
        {null}
      </ScreenFrame>
    );
    act(() => {
      tree = renderer.create(frame('Saving…'));
    });
    const words = () => tree.root.findAllByType(Text).map(node => node.props.children);
    expect(words()).toEqual(expect.arrayContaining(['Refused.', 'Saving…']));
    expect(words()).not.toContain('A hint');
    act(() => tree.update(frame(null)));
    expect(words()).toEqual(expect.arrayContaining(['Refused.', 'A hint']));
  });
});
