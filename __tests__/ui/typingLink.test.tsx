import React from 'react';
import {Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import TypingLink from '../../src/screens/manuscript/review/panel/TypingLink';
import TextLink from '../../src/ui/TextLink';

jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));

describe('TypingLink', () => {
  it('names the edit in the way and leads there instead of starting', () => {
    const onOpen = jest.fn();
    const begin = jest.fn();
    const open = {kind: 'change' as const, opId: 'op1'};
    const wait = {text: 'You can type here once edit 1 below it on the page is applied or dropped.', open, go: 'Go to edit 1 ›'};
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<TypingLink label="Type from here ›" offer={{disabled: false, wait, refused: null, begin}} disabled={false} onOpen={onOpen} />);
    });
    expect(tree.root.findAllByType(Text)[0].props.children).toBe(wait.text);
    const links = tree.root.findAllByType(TextLink);
    expect(links.map(link => link.props.label)).toEqual(['Go to edit 1 ›']);
    act(() => links[0].props.onPress());
    expect(onOpen).toHaveBeenCalledWith(open);
    expect(begin).not.toHaveBeenCalled();
  });
});
