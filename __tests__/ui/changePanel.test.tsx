// Renders the panel for a change (src/screens/manuscript/review/panel/ChangePanel.tsx,
// technical-design-page-workspace.md §1): switches between the changes of one line, Adjust…
// whose Cancel takes the nudges back, Drop… asked in place of the links.
import React from 'react';
import {Text} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import type {ChangeHunk, RecognizedEditOperation} from '../../src/domain/markerTypes';
import ChangePanel from '../../src/screens/manuscript/review/panel/ChangePanel';

jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/actions/penEditReview', () => ({loadPenEditStrokePoints: async () => null}));

function findPress(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance | null {
  const found = tree.root.findAll(node => (node.type === Text && String(node.props.children) === label) || node.props.accessibilityLabel === label)[0];
  let node: ReactTestInstance | null = found ?? null;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  return node;
}

function press(tree: renderer.ReactTestRenderer, label: string): void {
  const node = findPress(tree, label);
  act(() => node?.props.onPress());
}

const operation = {
  id: 'op1',
  kind: 'delete',
  edgeView: {edges: [{label: 'Start', before: 'big', after: 'red'}], result: null},
} as unknown as RecognizedEditOperation;
const hunk = {label: 'Delete', meta: '¶ 1'} as unknown as ChangeHunk;

function render(props: Partial<React.ComponentProps<typeof ChangePanel>> = {}) {
  const calls = {nudge: jest.fn(), drop: jest.fn(), switchTo: jest.fn(), adjusting: jest.fn()};
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <ChangePanel
        operation={operation}
        hunk={hunk}
        siblings={[{opId: 'op1', sign: {type: 'shape', shape: 'strike'}}, {opId: 'op2', sign: {type: 'number', label: '3'}}]}
        onSwitch={calls.switchTo}
        pen={null}
        editing={false}
        onEditing={() => undefined}
        onAdjusting={calls.adjusting}
        busy={false}
        onSaveText={() => undefined}
        onRecognizeAgain={() => undefined}
        onNudge={calls.nudge}
        onFixCase={() => undefined}
        onRemovePunct={() => undefined}
        onPunctChar={() => undefined}
        onDrop={calls.drop}
        dropConfirm={null}
        {...props}
      />,
    );
  });
  return {tree, calls};
}

describe('ChangePanel', () => {
  it('switches to another change of the line by its sign', () => {
    const {tree, calls} = render();
    press(tree, 'Change 3');
    expect(calls.switchTo).toHaveBeenCalledWith('op2');
  });

  it('keeps fine tuning behind Adjust…; Cancel takes the nudges back', () => {
    const {tree, calls} = render();
    expect(findPress(tree, 'Start one character later')).toBeNull();
    press(tree, 'Adjust…');
    expect(calls.adjusting).toHaveBeenLastCalledWith(true);
    press(tree, 'Start one character later');
    press(tree, 'Start one character later');
    expect(calls.nudge).toHaveBeenCalledTimes(2);
    press(tree, 'Cancel');
    expect(calls.nudge.mock.calls.slice(2)).toEqual([
      [0, -1],
      [0, -1],
    ]);
    expect(calls.adjusting).toHaveBeenLastCalledWith(false);
  });

  it('leaves nothing waiting when it goes while Adjust… is open', () => {
    const {tree, calls} = render();
    press(tree, 'Adjust…');
    expect(calls.adjusting).toHaveBeenLastCalledWith(true);
    act(() => tree.unmount());
    expect(calls.adjusting).toHaveBeenLastCalledWith(false);
  });

  it('Apply in Adjust… keeps the nudges', () => {
    const {tree, calls} = render();
    press(tree, 'Adjust…');
    press(tree, 'Start one character earlier');
    press(tree, 'Apply');
    expect(calls.nudge).toHaveBeenCalledTimes(1);
    expect(findPress(tree, 'Adjust…')).not.toBeNull();
  });

  it('shows Drop… and, while asked, the question instead of the links', () => {
    const {tree, calls} = render();
    press(tree, 'Drop…');
    expect(calls.drop).toHaveBeenCalled();
    const asked = render({dropConfirm: <Text>Drop it?</Text>});
    expect(findPress(asked.tree, 'Adjust…')).toBeNull();
  });

  it('lets the text be typed while it is still being read', () => {
    const onEditing = jest.fn();
    const pen = {view: {id: 'pe1', number: 4, pictureUri: 'file:///x.png'}, status: 'recognizing', text: ''} as unknown as React.ComponentProps<typeof ChangePanel>['pen'];
    const {tree} = render({pen, onEditing});
    expect(JSON.stringify(tree.toJSON())).toContain('Being read… or tap to write the text');
    press(tree, 'Correct the text of 4');
    expect(onEditing).toHaveBeenCalledWith(true);
  });

  it('cuts the text before an edge at its start and after it at its end, never next to the bar', () => {
    const {tree} = render();
    press(tree, 'Adjust…');
    const before = tree.root.findAll(node => node.type === Text && node.props.children === 'big')[0];
    const after = tree.root.findAll(node => node.type === Text && node.props.children === 'red')[0];
    expect(before.props.ellipsizeMode).toBe('head');
    expect(after.props.ellipsizeMode ?? 'tail').toBe('tail');
  });
});
