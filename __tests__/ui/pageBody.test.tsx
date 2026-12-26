// Renders the Review's page view (src/screens/manuscript/review/PageBody.tsx) with the text
// layout faked (40 characters a line, 30 dp high): the lines are drawn with the change in bold, its sign right of the text (the pen edit's
// number or the mark's shape) opens it, a tap on the line opens the line's first change, removed
// text underlines the words beside it, and a page not read yet says so.
import React from 'react';
import {Pressable, Text, View} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import type {EditMarkerPreview} from '../../src/domain/markerTypes';
import {FRAME, flowFrame} from '../../src/domain/pageView/pageFrame';
import TextLink from '../../src/ui/TextLink';
import {COLORS} from '../../src/ui/theme';
import DecideList from '../../src/screens/manuscript/review/DecideList';
import ThinkingSigns from '../../src/screens/manuscript/review/ThinkingSigns';
import PageBody from '../../src/screens/manuscript/review/PageBody';

jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
const preview = {
  fontWarning: null,
  changes: [{id: 'op1', kind: 'replace', owner: {penEditId: 'pe1', number: 4}}],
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

async function draw(props: Partial<React.ComponentProps<typeof PageBody>> = {}, height = 800) {
  const onOpen = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<PageBody page={0} preview={preview} current={null} onOpen={onOpen} {...props} />);
  });
  await act(async () => {
    const body = tree.root.findAll(node => typeof node.props.onLayout === 'function' && node.props.style)[0];
    body.props.onLayout({nativeEvent: {layout: {x: 0, y: 0, width: 612, height}}});
  });
  await layOut(tree);
  return {tree, onOpen};
}

/**
 * The text layout: each paragraph wrapped after 40 characters, one under the other; the To decide
 * heading 30 dp and each row 60 dp under them.
 */
async function layOut(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    let y = 0;
    tree.root
      .findAll(node => node.type === Text && typeof node.props.onTextLayout === 'function')
      .forEach(node => {
        const text = textOf(node.props.children);
        const lines = [];
        for (let start = 0; start < Math.max(1, text.length); start += 40) {
          lines.push({text: text.slice(start, start + 40), y: lines.length * 30, height: 30});
        }
        node.props.onTextLayout({nativeEvent: {lines}});
        node.props.onLayout({nativeEvent: {layout: {x: 0, y, width: 400, height: lines.length * 30}}});
        y += lines.length * 30 + 12;
      });
    const list = tree.root.findAll(node => node.type === DecideList);
    list.forEach(node =>
      node
        .findAll(item => (item.type === Text || item.type === View) && typeof item.props.onLayout === 'function')
        .forEach(item => {
          const height = item.type === Text ? 30 : 60;
          item.props.onLayout({nativeEvent: {layout: {x: 0, y, width: 400, height}}});
          y += height;
        }),
    );
  });
}

function textOf(children: unknown): string {
  return ([] as unknown[])
    .concat(children)
    .map(child =>
      typeof child === 'string' ? child : child && typeof child === 'object' && 'props' in child ? textOf((child as {props: {children: unknown}}).props.children) : '',
    )
    .join('');
}

// In a 612 × 800 dp body: the first sign's centre and the first line's middle.
const frame = flowFrame({width: 612, height: 800});
const SIGN_X = frame.columnX;
const LINE_Y = FRAME.textTop + 15;

describe('PageBody', () => {
  it('shows the signs of thinking pages left of the text', async () => {
    const {tree} = await draw({thinkingSigns: new Map([['a', ['T1', '+2']], ['other', ['T5']]])});
    const signs = tree.root.findAllByType(ThinkingSigns)[0];
    expect(signs.props.rows).toEqual([{key: expect.any(String), top: FRAME.textTop, labels: ['T1', '+2']}]);
    expect(texts(signs)).toEqual(['T1', '+2']);
    const lefts = signs.findAll(node => node.type === View && Array.isArray(node.props.style)).map(node => node.props.style[1].left);
    lefts.forEach(left => expect(left).toBeGreaterThanOrEqual(0));
    expect(Math.max(...lefts) + FRAME.sign).toBeLessThan(FRAME.textLeft - 16);
  });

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
      changes: [
        {id: 'x', kind: 'insert', owner: {penEditId: 'pe2', number: 2}},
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
      changes: ['p', 'q', 'r', 's'].map(op => ({id: op, kind: 'swap'})),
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
      changes: [{id: 'i', kind: 'insert', owner: {penEditId: 'pe7', number: 7}}],
      results: {a: {segments: [{text: 'Start '}, {text: 'a long piece of new text that runs on to the next line', style: 'inserted', op: 'i'}], at: {i: 6}, changes: 1}},
    } as unknown as EditMarkerPreview;
    const {tree} = await draw({preview: long});
    expect(texts(tree.root).filter(text => text === '7')).toHaveLength(1);
  });

  it('gives a change that only puts in a space its sign and underlines the words beside it', async () => {
    const spaced = {
      ...preview,
      changes: [{id: 's', kind: 'space'}],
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
      changes: [{id: 'd', kind: 'delete'}],
      results: {a: {segments: [{text: 'The red car'}], at: {d: 8}, changes: 1}},
    } as unknown as EditMarkerPreview;
    const {tree} = await draw({preview: removed});
    const underlined = tree.root
      .findAll(node => node.type === Text && JSON.stringify(node.props.style ?? '').includes('underline'))
      .map(node => node.props.children);
    expect(underlined).toEqual(['red', 'car']);
  });

  it('lists every item to decide under the text, with the whole recognized text of tagged text', async () => {
    const long = 'softly and slowly, as if the whole house were listening to the rain';
    const decide = {
      ...preview,
      toDecide: [
        {key: 'q', kind: 'noMark', summary: 'Text 6', reason: 'No mark found.', number: 6, rect: {left: 100, top: 300, right: 200, bottom: 340}, words: '', newText: {status: 'ready', text: long}},
        {key: 'u', kind: 'placeOpen', summary: 'Insertion 2', reason: 'Two places.', number: 2, rect: {left: 100, top: 100, right: 200, bottom: 140}, words: 'fox'},
      ],
    } as unknown as EditMarkerPreview;
    const {tree, onOpen} = await draw({preview: decide});
    const shown = texts(tree.root);
    expect(shown).toContain('To decide on this page · not applied with Apply page');
    expect(shown).toContain('Insertion 2 · Two places.');
    expect(shown).toContain('Text 6 · No mark found.');
    expect(shown).toContain(long);
    expect(shown).toContain('6?');
    expect(shown).toContain('2?');
    const row = tree.root.findAll(node => node.props.accessibilityLabel === 'To decide: Text 6 · No mark found.' && typeof node.props.onPress === 'function')[0];
    act(() => row.props.onPress());
    expect(onOpen).toHaveBeenCalledWith({kind: 'decide', key: 'q'});
  });

  it('starts every paragraph at the same left edge and wraps it left of the sign column', async () => {
    const {tree} = await draw();
    const column = tree.root.findAll(node => JSON.stringify(node.props.style ?? '').includes(`"width":${frame.textWidth}`))[0];
    expect(JSON.stringify(column.props.style)).toContain(`"left":${FRAME.textLeft}`);
    expect(FRAME.textLeft + frame.textWidth).toBeLessThan(frame.columnX - FRAME.sign / 2);
  });

  it('draws text that is bold in the note in the regular weight: bold marks new text only', async () => {
    const bold = {
      ...preview,
      pageText: {textboxes: [{...(preview.pageText as {textboxes: object[]}).textboxes[0], bold: true, heading: true}]},
    } as unknown as EditMarkerPreview;
    const {tree} = await draw({preview: bold});
    const paragraph = tree.root.findAll(node => node.type === Text && typeof node.props.onTextLayout === 'function')[0];
    expect(JSON.stringify(paragraph.props.style)).not.toContain('700');
  });

  it('keeps its signs when the text changes but the layout reports nothing new (Adjust by a letter)', async () => {
    const {tree} = await draw();
    const moved = {
      ...preview,
      results: {a: {segments: [{text: 'The '}, {text: 'slower', style: 'inserted', op: 'op1'}, {text: ' fox'}], at: {op1: 4}, changes: 1}},
    } as unknown as EditMarkerPreview;
    await act(async () => {
      tree.update(<PageBody page={0} preview={moved} current={null} onOpen={jest.fn()} />);
    });
    expect(texts(tree.root)).toContain('slower');
    expect(texts(tree.root)).toContain('4');
  });

  it('lists what waits for a decision on a page without text and opens the panel there', async () => {
    const empty = {
      ...preview,
      changes: [],
      results: {},
      pageText: {textboxes: []},
      toDecide: [
        {key: 'q', kind: 'noMark', summary: 'Text 6', reason: 'No mark found.', number: 6, rect: {left: 100, top: 300, right: 200, bottom: 340}},
        {key: 'u', kind: 'placeOpen', summary: 'Insertion 2', reason: 'Two places.', number: 2, rect: {left: 100, top: 100, right: 200, bottom: 140}},
      ],
    } as unknown as EditMarkerPreview;
    const renderPanel = jest.fn(() => null);
    const {tree, onOpen} = await draw({preview: empty, renderPanel});
    const shown = texts(tree.root);
    expect(shown).toContain('No text on this page.');
    expect(shown).toContain('Insertion 2 · Two places.');
    expect(shown).toContain('Text 6 · No mark found.');
    expect(renderPanel).toHaveBeenCalled();
    const row = tree.root.findAll(node => node.props.accessibilityLabel === 'To decide: Text 6 · No mark found.' && typeof node.props.onPress === 'function')[0];
    act(() => row.props.onPress());
    expect(onOpen).toHaveBeenCalledWith({kind: 'decide', key: 'q'});
  });

  it('says only "No text on this page." when a page without text has nothing to decide', async () => {
    const empty = {...preview, changes: [], results: {}, pageText: {textboxes: []}} as unknown as EditMarkerPreview;
    const {tree} = await draw({preview: empty});
    expect(texts(tree.root)).toEqual(['No text on this page.']);
  });

  const many = (count: number) =>
    ({
      ...preview,
      results: {},
      pageText: {textboxes: Array.from({length: count}, (_, index) => ({...(preview.pageText as {textboxes: object[]}).textboxes[0], uuid: `p${index}`, numInPage: index}))},
      changes: [],
    }) as unknown as EditMarkerPreview;
  const size = (tree: renderer.ReactTestRenderer) => {
    const node = tree.root.findAll(item => item.type === Text && typeof item.props.onTextLayout === 'function')[0];
    return ([] as Array<{fontSize?: number}>).concat(node.props.style).reduce((found, style) => style?.fontSize ?? found, 0);
  };

  it('steps a full page down to the readable minimum, never below', async () => {
    const {tree} = await draw({preview: many(60)});
    await layOut(tree);
    await layOut(tree);
    expect(size(tree)).toBe(16);
  });

  it('grows back when the text gets shorter, but not while a field or Adjust is open', async () => {
    const {tree} = await draw({preview: many(30)});
    await layOut(tree);
    expect(size(tree)).toBeLessThan(20);
    await act(async () => {
      tree.update(<PageBody page={0} preview={many(2)} current={null} onOpen={jest.fn()} holdSize />);
    });
    expect(size(tree)).toBeLessThan(20);
    await act(async () => {
      tree.update(<PageBody page={0} preview={many(2)} current={null} onOpen={jest.fn()} />);
    });
    expect(size(tree)).toBe(20);
  });

  it('puts what does not fit at the minimum into a further part, with Below and Above to turn', async () => {
    const page = {
      ...many(40),
      toDecide: [{key: 'q', kind: 'noMark', summary: 'Text 6', reason: 'No mark found.', number: 6, rect: null, words: '', newText: {status: 'ready', text: 'late words'}}],
    } as unknown as EditMarkerPreview;
    const {tree} = await draw({preview: page});
    await layOut(tree);
    await layOut(tree);
    const link = (start: string) => tree.root.findAll(node => node.type === TextLink && node.props.label.startsWith(start))[0];
    expect(link('▾ Below').props.label).toBe('▾ Below · 1 to decide');
    expect(tree.root.findAll(node => node.type === Pressable && node.props.accessibilityLabel === 'To decide: Text 6 · No mark found.')).toHaveLength(0);
    // Turn down to the last part (the faked layout keeps its size, so there are several).
    while (link('▾ Below')) {
      act(() => link('▾ Below').props.onPress());
    }
    expect(link('▴ Above')).toBeDefined();
    expect(tree.root.findAll(node => node.type === Pressable && node.props.accessibilityLabel === 'To decide: Text 6 · No mark found.')).toHaveLength(1);
    act(() => link('▴ Above').props.onPress());
    expect(link('▾ Below').props.label).toBe('▾ Below · 1 to decide');
  });

  it('shows the part that holds the open item', async () => {
    const page = {
      ...many(40),
      toDecide: [{key: 'q', kind: 'noMark', summary: 'Text 6', reason: 'No mark found.', number: 6, rect: null, words: '', newText: {status: 'ready', text: 'late words'}}],
    } as unknown as EditMarkerPreview;
    const {tree} = await draw({preview: page});
    await layOut(tree);
    await layOut(tree);
    await act(async () => {
      tree.update(<PageBody page={0} preview={page} current={{kind: 'decide', id: 'q'}} onOpen={jest.fn()} />);
    });
    expect(tree.root.findAll(node => node.type === TextLink && node.props.label === '▴ Above')).toHaveLength(1);
  });

  it('draws a change whose place is unsure with a dashed sign and its new text grey', async () => {
    const {tree} = await draw({unsure: new Set(['op1'])});
    expect(tree.root.findAll(node => node.props.dashed === true && node.props.label === undefined).length).toBeGreaterThan(0);
    const slow = tree.root.findAll(node => node.type === Text && node.props.children === 'slow')[0];
    expect(JSON.stringify(slow.props.style)).toContain(COLORS.muted);
    const sure = (await draw()).tree.root.findAll(node => node.type === Text && node.props.children === 'slow')[0];
    expect(JSON.stringify(sure.props.style)).not.toContain(COLORS.muted);
  });

  it('says a page is being read while it has no reading', async () => {
    const {tree} = await draw({preview: null, page: 3});
    expect(texts(tree.root)).toContain('Reading page 4…');
  });
});
