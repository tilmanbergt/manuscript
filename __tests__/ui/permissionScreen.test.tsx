// Without file access nothing opens; Ask again brings the question back (#63).
import React from 'react';
import {Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: () => undefined}));
jest.mock('../../src/actions/problemReport', () => ({writeProblemReport: jest.fn()}));

import PermissionScreen from '../../src/screens/PermissionScreen';

function open(onAsk: () => Promise<boolean>) {
  const onGranted = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<PermissionScreen onAsk={onAsk} onGranted={onGranted} onClose={() => {}} />);
  });
  return {
    onGranted,
    shown: () => tree.root.findAllByType(Text).map(t => ([] as unknown[]).concat(t.props.children).join('')),
    askAgain: () => act(async () => tree.root.findAll(n => n.props.label === 'Ask again')[0].props.onPress()),
  };
}

describe('PermissionScreen', () => {
  it('goes on when the permissions are granted', async () => {
    const screen = open(async () => true);
    expect(screen.shown()).toContain('Manuscript needs access to your files.');
    await screen.askAgain();
    expect(screen.onGranted).toHaveBeenCalledTimes(1);
  });

  it('says so when they are declined again, and can ask once more', async () => {
    const onAsk = jest.fn().mockResolvedValue(false);
    const screen = open(onAsk);
    await screen.askAgain();
    expect(screen.onGranted).not.toHaveBeenCalled();
    expect(screen.shown().join(' ')).toContain('File access is still not allowed.');
    await screen.askAgain();
    expect(onAsk).toHaveBeenCalledTimes(2);
  });
});
