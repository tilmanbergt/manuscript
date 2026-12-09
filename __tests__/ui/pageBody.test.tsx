// Renders the Review's page view (src/screens/manuscript/review/PageBody.tsx) with a measured
// page: the lines are drawn with the change in bold, its sign right of the text (the pen edit's
// number or the mark's shape) opens it, a tap on the line opens the line's first change, removed
// text underlines the words beside it, and a page not read yet says so.
import React from 'react';
import {Pressable, Text} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import type {EditMarkerPreview} from '../../src/domain/markerTypes';
import {FRAME, pageFrame} from '../../src/domain/pageView/pageFrame';
import PageBody from '../../src/screens/manuscript/review/PageBody';

jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
jest.mock('../../src/storage/settingsFile', () => ({
  getSettings: () => ({layout: {margins: {left: 100, top: 100, right: 280, bottom: 625}, breakBefore: [], blockGap: 18, headingGap: 48}}),
}));
jest.mock('../../src/actions/markerCalibration', () => ({getEditMarkerCalibration: () => ({offsetX: 0, offsetY: 0, widthAdjustment: 30})}));
// 10 px per character; a text longer than 40 characters breaks after the 40th.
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
          // A word starting at or after character 40 goes on the second line.
          const second = match.index >= 40;
          const left = (match.index - (second ? 40 : 0)) * 10;
          words.push({start: match.index, end: match.index + match[0].length, lineIndex: second ? 1 : 0, left, right: left + match[0].length * 10});
        }
        const lines =
          text.length > 40
            ? [
                {start: 0, end: 40, top: 0, bottom: 40, left: 0, right: 400},
                {start: 40, end: text.length, top: 40, bottom: 80, left: 0, right: (text.length - 40) * 10},
              ]
            : [{start: 0, end: text.length, top: 0, bottom: 40, left: 0, right: text.length * 10}];
        const height = lines.length * 40;
        return [paragraph.id, {measurement: {lines, words, layoutHeight: height}, height}];
      }),
    ),
}));

const preview = {
  hunks: [],
  fontWarning: null,
  operations: [{id: 'op1', kind: 'replace', penEditId: 'pe1', penEditNumber: 4}],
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
      .map(child => (typeof child === 'string' || typeof child === 'number' ? String(child) : ''))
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
    body.props.onLayout({nativeEvent: {layout: {x: 0, y: 0, width: 612, height: 800}}});
  });
  return {tree, onOpen};
}

// The one-line paragraph of 800 × 40 px at (100, 100) in a 612 × 800 dp body: the first sign's
// centre and the line's middle.
const frame = pageFrame({left: 100, top: 100, right: 900, bottom: 140}, {width: 612, height: 800});
const SIGN_X = frame.columnX;
const LINE_Y = frame.offsetY + 120 * frame.scale;

describe('PageBody', () => {
  it('draws the page as it will read, the change in bold', async () => {
    const {tree} = await draw();
    expect(texts(tree.root)).toContain('slow');
    const bold = tree.root.findAll(node => node.type === Text && node.props.children === 'slow')[0];
    expect(JSON.stringify(bold.props.style)).toContain('700');
  });

  it("shows the pen edit's number right of the text; the sign and the line open the change", async () => {
    const {tree, onOpen} = await draw();
    expect(texts(tree.root)).toContain('4');
    const page = tree.root.findByType(Pressable);
    act(() => page.props.onPress({nativeEvent: {locationX: SIGN_X, locationY: LINE_Y}}));
    expect(onOpen).toHaveBeenCalledWith({kind: 'change', opId: 'op1'});
    onOpen.mockClear();
    act(() => page.props.onPress({nativeEvent: {locationX: FRAME.textLeft + 30, locationY: LINE_Y}}));
    expect(onOpen).toHaveBeenCalledWith({kind: 'change', opId: 'op1'});
    onOpen.mockClear();
    act(() => page.props.onPress({nativeEvent: {locationX: FRAME.textLeft + 30, locationY: LINE_Y + 200}}));
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('puts one sign per change on the line, left to right; a shape for a mark without text', async () => {
    const two = {
      ...preview,
      operations: [
        {id: 'x', kind: 'insert', penEditId: 'pe2', penEditNumber: 2},
        {id: 'y', kind: 'swap'},
      ],
      results: {a: {segments: [{text: 'A', style: 'inserted', op: 'x'}, {text: ' quick '}, {text: 'B', style: 'inserted', op: 'y'}], at: {x: 0, y: 8}, changes: 2}},
    } as unknown as EditMarkerPreview;
    const {tree, onOpen} = await draw({preview: two});
    expect(texts(tree.root)).toContain('2');
    const page = tree.root.findByType(Pressable);
    act(() => page.props.onPress({nativeEvent: {locationX: SIGN_X, locationY: LINE_Y}}));
    expect(onOpen).toHaveBeenLastCalledWith({kind: 'change', opId: 'x'});
    act(() => page.props.onPress({nativeEvent: {locationX: SIGN_X + FRAME.step, locationY: LINE_Y}}));
    expect(onOpen).toHaveBeenLastCalledWith({kind: 'change', opId: 'y'});
  });

  it('shows three signs and "+n"; "+n" opens the first change it stands for', async () => {
    const segments = ['p', 'q', 'r', 's'].flatMap(op => [{text: op.toUpperCase(), style: 'inserted', op}, {text: ' '}]);
    const four = {
      ...preview,
      operations: ['p', 'q', 'r', 's'].map(op => ({id: op, kind: 'swap'})),
      results: {a: {segments, at: {p: 0, q: 2, r: 4, s: 6}, changes: 4}},
    } as unknown as EditMarkerPreview;
    const {tree, onOpen} = await draw({preview: four});
    expect(texts(tree.root)).toContain('+1');
    const page = tree.root.findByType(Pressable);
    act(() => page.props.onPress({nativeEvent: {locationX: SIGN_X + 3 * FRAME.step, locationY: LINE_Y}}));
    expect(onOpen).toHaveBeenLastCalledWith({kind: 'change', opId: 's'});
  });

  it('puts the sign of a change over two lines only beside its first line', async () => {
    const long = {
      ...preview,
      operations: [{id: 'i', kind: 'insert', penEditId: 'pe7', penEditNumber: 7}],
      results: {a: {segments: [{text: 'Start '}, {text: 'a long piece of new text that runs on to the next line', style: 'inserted', op: 'i'}], at: {i: 6}, changes: 1}},
    } as unknown as EditMarkerPreview;
    const {tree} = await draw({preview: long});
    expect(texts(tree.root).filter(text => text === '7')).toHaveLength(1);
  });

  it('gives a change that only puts in a space its sign and underlines the words beside it', async () => {
    const spaced = {
      ...preview,
      operations: [{id: 's', kind: 'space'}],
      results: {a: {segments: [{text: 'the red'}, {text: ' ', style: 'inserted', op: 's'}, {text: 'car'}], at: {s: 7}, changes: 1}},
    } as unknown as EditMarkerPreview;
    const {tree, onOpen} = await draw({preview: spaced});
    act(() => tree.root.findByType(Pressable).props.onPress({nativeEvent: {locationX: SIGN_X, locationY: LINE_Y}}));
    expect(onOpen).toHaveBeenCalledWith({kind: 'change', opId: 's'});
    const underlined = tree.root
      .findAll(node => node.type === Text && JSON.stringify(node.props.style ?? '').includes('underline'))
      .map(node => node.props.children);
    expect(underlined).toEqual(['red', 'car']);
  });

  it('underlines the words on both sides of removed text', async () => {
    const removed = {
      ...preview,
      operations: [{id: 'd', kind: 'delete'}],
      results: {a: {segments: [{text: 'The red car'}], at: {d: 8}, changes: 1}},
    } as unknown as EditMarkerPreview;
    const {tree} = await draw({preview: removed});
    const underlined = tree.root
      .findAll(node => node.type === Text && JSON.stringify(node.props.style ?? '').includes('underline'))
      .map(node => node.props.children);
    expect(underlined).toEqual(['red', 'car']);
  });

  it('lists what waits for a decision under the text; an unsure place stays beside its line', async () => {
    const decide = {
      ...preview,
      toDecide: [
        {key: 'q', kind: 'noMark', summary: 'Text 6', reason: 'No mark found.', number: 6, rect: {left: 100, top: 300, right: 200, bottom: 340}},
        {key: 'u', kind: 'placeOpen', summary: 'Insertion 2', reason: 'Two places.', number: 2, rect: {left: 100, top: 100, right: 200, bottom: 140}},
      ],
    } as unknown as EditMarkerPreview;
    const {tree, onOpen} = await draw({preview: decide});
    const shown = texts(tree.root);
    expect(shown).toContain('To decide on this page · not applied with Apply page');
    expect(shown).toContain('6?');
    expect(shown.some(text => text.startsWith('Text 6'))).toBe(true);
    expect(shown.some(text => text.startsWith('Insertion 2'))).toBe(false);
    const row = tree.root.findAll(node => node.props.accessibilityLabel === 'To decide: Text 6' && typeof node.props.onPress === 'function')[0];
    act(() => row.props.onPress());
    expect(onOpen).toHaveBeenCalledWith({kind: 'decide', key: 'q'});
  });

  it('says a page is being read while it has no reading', async () => {
    const {tree} = await draw({preview: null, page: 3});
    expect(texts(tree.root)).toContain('Reading page 4…');
  });
});
