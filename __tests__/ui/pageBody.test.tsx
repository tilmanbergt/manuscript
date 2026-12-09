// Renders the Review's page view (src/screens/manuscript/review/PageBody.tsx) with a measured
// page: the lines are drawn with the change in bold, a tap on it opens it, plain text opens
// nothing, and a page not read yet says so.
import React from 'react';
import {Pressable, Text} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import type {EditMarkerPreview} from '../../src/domain/markerTypes';
import PageBody from '../../src/screens/manuscript/review/PageBody';

jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
jest.mock('../../src/storage/settingsFile', () => ({
  getSettings: () => ({layout: {margins: {left: 100, top: 100, right: 280, bottom: 625}, breakBefore: [], blockGap: 18, headingGap: 48}}),
}));
jest.mock('../../src/actions/markerCalibration', () => ({getEditMarkerCalibration: () => ({offsetX: 0, offsetY: 0, widthAdjustment: 30})}));
// 10 px per character, lines as the text's words fit 40 characters.
jest.mock('../../src/actions/pageViewMeasure', () => ({
  notePageSize: async () => ({width: 1000, height: 1000}),
  measurePageView: async (paragraphs: Array<{id: string; segments: Array<{text: string}>}>) =>
    new Map(
      paragraphs.map(paragraph => {
        const text = paragraph.segments.map(segment => segment.text).join('');
        const words: Array<{start: number; end: number; lineIndex: number; left: number; right: number}> = [];
        const pattern = /\S+/g;
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(text))) {
          words.push({start: match.index, end: match.index + match[0].length, lineIndex: 0, left: match.index * 10, right: (match.index + match[0].length) * 10});
        }
        const lines = [{start: 0, end: text.length, top: 0, bottom: 40, left: 0, right: text.length * 10}];
        return [paragraph.id, {measurement: {lines, words, layoutHeight: 40}, height: 40}];
      }),
    ),
}));

const preview = {
  hunks: [],
  fontWarning: null,
  operations: [{id: 'op1', kind: 'replace'}],
  toDecide: [],
  canApply: true,
  applyPlan: null,
  base: null,
  penEdits: [],
  pendingCount: 0,
  results: {
    a: {segments: [{text: 'The '}, {text: 'slow', style: 'inserted', op: 'op1'}, {text: ' fox'}], at: {op1: 4}, changes: 1},
  },
  pageText: {
    textboxes: [
      {uuid: 'a', numInPage: 1, text: 'The quick fox', rect: {left: 100, top: 100, right: 900, bottom: 140}, fontSize: 30, fontPath: null, bold: false, heading: false, region: 'text'},
    ],
  },
} as unknown as EditMarkerPreview;

function texts(root: ReactTestInstance): string[] {
  return root.findAllByType(Text).map(node =>
    ([] as unknown[])
      .concat(node.props.children)
      .map(child => (typeof child === 'string' ? child : ''))
      .join(''),
  );
}

async function draw(props: Partial<React.ComponentProps<typeof PageBody>> = {}) {
  const onOpen = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<PageBody notePath="/n.note" page={0} preview={preview} current={null} onOpen={onOpen} {...props} />);
  });
  await act(async () => {
    const body = tree.root.findAll(node => typeof node.props.onLayout === 'function' && node.props.style)[0];
    body.props.onLayout({nativeEvent: {layout: {x: 0, y: 0, width: 572, height: 800}}});
  });
  return {tree, onOpen};
}

describe('PageBody', () => {
  it('draws the page as it will read, the change in bold', async () => {
    const {tree} = await draw();
    expect(texts(tree.root)).toContain('slow');
    const bold = tree.root.findAll(node => node.type === Text && node.props.children === 'slow')[0];
    expect(JSON.stringify(bold.props.style)).toContain('700');
  });

  it('opens a change tapped, and nothing for plain text', async () => {
    const {tree, onOpen} = await draw();
    const page = tree.root.findByType(Pressable);
    // Scale 0.5 (500 dp for 1000 px), the page box 36 dp from the left, the paragraph at 50 dp:
    // "slow" is at 40–80 px in it, 20–40 dp.
    act(() => page.props.onPress({nativeEvent: {locationX: 36 + 50 + 30, locationY: 60}}));
    expect(onOpen).toHaveBeenCalledWith({kind: 'change', opId: 'op1'});
    onOpen.mockClear();
    act(() => page.props.onPress({nativeEvent: {locationX: 36 + 50 + 57, locationY: 60}}));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('says a page is being read while it has no reading', async () => {
    const {tree} = await draw({preview: null, page: 3});
    expect(texts(tree.root)).toContain('Reading page 4…');
  });
});
