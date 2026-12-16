// Renders the To decide panel (src/screens/manuscript/review/panel/DecidePanel.tsx,
// technical-design-page-parts-to-decide.md §3.5) and its actions: place open (Here with its edges
// behind Adjust…), "?" (Pick a mark on this page ›, Insert right here, Draw a mark in the note ›) and unclear (a reading, then Here; Ignore).
import React from 'react';
import {Text} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import type {DecideEntry} from '../../src/domain/manuscriptPages';
import type {ToDecideItem} from '../../src/domain/marks/toDecide';
import type {PickCandidate} from '../../src/domain/marks/pickCandidates';
import DecidePanel from '../../src/screens/manuscript/review/panel/DecidePanel';
import PickPanel from '../../src/screens/manuscript/review/panel/PickPanel';

jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/actions/penEditReview', () => ({loadPenEditStrokePoints: async () => null}));

function press(tree: renderer.ReactTestRenderer, label: string): void {
  const text = tree.root.findAll(node => node.type === Text && String(node.props.children) === label)[0];
  let node: ReactTestInstance | null = text;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  act(() => node?.props.onPress());
}

const TEXT = 'the big red car and more words here';
const base: ToDecideItem = {kind: 'unclear', key: 'k', summary: '', reason: 'why', rect: {left: 100, top: 200, right: 150, bottom: 240}, strokes: [], words: '', readings: [], guess: null};
const at = {uuid: 'tb1', numInPage: 1, lineIndex: 0, start: 4, end: 7};

function render(item: ToDecideItem, canPick = false) {
  const calls = {here: jest.fn(), selectMark: jest.fn(), pickMark: jest.fn(), placeHere: jest.fn(), keepAs: jest.fn(), step: jest.fn(), ignore: jest.fn(), drop: jest.fn()};
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <DecidePanel
        entry={{key: `0:${item.key}`, page: 0, item} as DecideEntry}
        pen={null}
        insert="small"
        busy={false}
        editing={false}
        onEditing={() => undefined}
        onSaveText={() => undefined}
        onRecognizeAgain={() => undefined}
        onHere={calls.here}
        onSelectMark={calls.selectMark}
        onPickMark={canPick ? calls.pickMark : null}
        onPlaceHere={calls.placeHere}
        onKeepAs={calls.keepAs}
        onStepParagraph={calls.step}
        onIgnore={calls.ignore}
        onDrop={calls.drop}
        dropConfirm={null}
      />,
    );
  });
  return {tree, calls};
}

describe('To decide panel', () => {
  it('place open: the result with the new text, the place with ‹ › behind Adjust…, Here takes the moved edges', () => {
    const {tree, calls} = render({...base, kind: 'placeOpen', summary: 'Replacement 3', reason: 'Two lines.', guess: at, text: TEXT, penEditId: 'pe', number: 3});
    expect(JSON.stringify(tree.toJSON())).toContain('the small red car');
    expect(JSON.stringify(tree.toJSON())).toContain('3?');
    press(tree, 'Adjust…');
    press(tree, '›');
    press(tree, 'Done');
    press(tree, 'Here');
    expect(calls.here).toHaveBeenCalledWith([1]);
  });

  it('"?": Insert right here, Draw a mark in the note ›, Comment, Image, Drop…; no Pick a mark without one on the page', () => {
    const {tree, calls} = render({...base, kind: 'noMark', summary: 'Text ?', penEditId: 'pe', canPlaceHere: true});
    expect(JSON.stringify(tree.toJSON())).not.toContain('Pick a mark');
    press(tree, 'Draw a mark in the note ›');
    press(tree, 'Insert right here');
    press(tree, 'Comment');
    press(tree, 'Image');
    press(tree, 'Drop…');
    expect([calls.selectMark, calls.placeHere, calls.drop].map(call => call.mock.calls.length)).toEqual([1, 1, 1]);
    expect(calls.keepAs.mock.calls).toEqual([['comment'], ['image']]);
  });

  it('"?" with a mark on the page: Pick a mark on this page › comes first', () => {
    const {tree, calls} = render({...base, kind: 'noMark', summary: 'Text ?', penEditId: 'pe', canPlaceHere: true}, true);
    const labels = tree.root.findAll(node => node.type === Text).map(node => String(node.props.children));
    expect(labels.indexOf('Pick a mark on this page ›')).toBeLessThan(labels.indexOf('Insert right here'));
    press(tree, 'Pick a mark on this page ›');
    expect(calls.pickMark).toHaveBeenCalledTimes(1);
  });

  it('place open and unclear offer no Comment or Image (only text without a mark is a sidemark to keep)', () => {
    const {tree} = render({...base, kind: 'placeOpen', summary: 'Replacement 3', guess: at, text: TEXT, penEditId: 'pe', number: 3});
    const labels = tree.root.findAll(node => node.type === Text).map(node => String(node.props.children));
    expect(labels).not.toContain('Comment');
    expect(labels).not.toContain('Image');
  });

  it('a comment without a paragraph: ‹ Paragraph above · Paragraph below ›, Drop…', () => {
    const {tree, calls} = render({...base, kind: 'noParagraph', summary: 'Comment', reason: 'No paragraph on this page.', penEditId: 'pe'});
    expect(JSON.stringify(tree.toJSON())).toContain('Comment without a paragraph');
    press(tree, '‹ Paragraph above');
    press(tree, 'Paragraph below ›');
    press(tree, 'Drop…');
    expect(calls.step.mock.calls).toEqual([['above'], ['below']]);
    expect(calls.drop).toHaveBeenCalledTimes(1);
  });

  it('unclear: a reading offered, its place, then Here; Ignore; Remove strokes…', () => {
    const change = {id: 'op', range: {kind: 'delete' as const, start: 4, end: 5}} as never;
    const {tree, calls} = render({
      ...base,
      summary: 'Slash',
      words: 'big',
      ignore: {rect: base.rect as NonNullable<typeof base.rect>, hash: 'a'},
      removableNums: [5],
      options: [{label: 'Slash', reason: null, at: {...at, end: 5}, text: TEXT, change}],
    });
    expect(JSON.stringify(tree.toJSON())).toContain('Under it');
    expect(JSON.stringify(tree.toJSON())).toContain('the ig red');
    press(tree, 'Here');
    expect(calls.here).toHaveBeenCalledWith(null, 0);
    press(tree, 'Ignore');
    press(tree, 'Remove strokes…');
    expect([calls.ignore, calls.drop].map(call => call.mock.calls.length)).toEqual([1, 1]);
  });

  it('keeps the actions in their own block at the foot, after the question; none while Adjust… is open', () => {
    const {tree} = render({...base, kind: 'placeOpen', summary: 'Replacement 3', guess: at, text: TEXT, penEditId: 'pe', number: 3});
    const block = tree.root.findAll(node => JSON.stringify(node.props.style ?? '').includes('"marginTop":"auto"'))[0];
    expect(block).toBeDefined();
    expect(block.findAll(node => node.type === Text).map(node => String(node.props.children))).toEqual(['Here', 'Adjust…', 'Drop…']);
    press(tree, 'Adjust…');
    expect(tree.root.findAll(node => JSON.stringify(node.props.style ?? '').includes('"marginTop":"auto"'))).toHaveLength(0);
  });
});

describe('Pick a mark: the preview', () => {
  const candidate: PickCandidate = {target: {kind: 'change', opId: 'd1'}, strokeNums: [11], kind: 'replacement', place: {...at, start: 8, end: 11}, text: TEXT};

  it('names what the mark does, shows the text as it will read, and offers Link · Pick another · Cancel', () => {
    const calls = {link: jest.fn(), another: jest.fn(), cancel: jest.fn()};
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <PickPanel name="Text ?" candidate={candidate} insert="small" busy={false} onLink={calls.link} onPickAnother={calls.another} onCancel={calls.cancel} />,
      );
    });
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('Text ? replaces \\"red\\"');
    expect(json).toContain('small');
    press(tree, 'Link');
    press(tree, 'Pick another');
    press(tree, 'Cancel');
    expect([calls.link, calls.another, calls.cancel].map(call => call.mock.calls.length)).toEqual([1, 1, 1]);
  });
});
