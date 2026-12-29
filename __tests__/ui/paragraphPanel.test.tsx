// Renders the Review's paragraph and contents panels (technical-design-page-workspace.md §5) with
// a fake outline: a paragraph's status and level, the question for a heading with subheadings,
// what a planned level waits for, and the contents with their pages.
import React from 'react';
import {Pressable, Text, View} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import {buildOutline} from '../../src/domain/outlineModel';
import {plannedOrder, type PlannedChange} from '../../src/domain/outlinePlan';
import type {ScannedTextBox} from '../../src/domain/exportClassification';
import type {Outline} from '../../src/screens/manuscript/outline/useOutline';
import ContentsPanel from '../../src/screens/manuscript/review/panel/ContentsPanel';
import ParagraphPanel from '../../src/screens/manuscript/review/panel/ParagraphPanel';

jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
jest.mock('../../src/actions/penEditReview', () => ({loadPenEditStrokePoints: async () => null}));

const item = (numInPage: number, text: string, page = 0): ScannedTextBox => ({
  page,
  numInPage,
  userData: null,
  text,
  role: 'paragraph',
  styleSignature: '',
  fontSize: 36,
  bold: false,
  italic: false,
  border: false,
  rect: {left: 100, top: numInPage * 100, right: 900, bottom: numInPage * 100 + 80},
});

function fakeOutline(lines: string[], plan: PlannedChange[] = [], check: Outline['check'] = null): Outline {
  const blocks = buildOutline(
    lines.map((text, index) => item(index, text, index < 4 ? 0 : 1)),
    {},
    {0: {state: 'read', preview: {changes: []}} as never, 1: {state: 'read', preview: {changes: []}} as never},
  );
  return {
    blocks,
    links: [],
    loading: false,
    busy: false,
    status: null,
    clearStatus: jest.fn(),
    progress: null,
    selectedKey: null,
    select: jest.fn(),
    load: jest.fn(),
    clear: jest.fn(),
    setStatus: jest.fn(),
    plan,
    planned: plan.length > 0 ? plannedOrder(blocks, plan) : null,
    check,
    checking: false,
    move: jest.fn(),
    setLevel: jest.fn(),
    setText: jest.fn(),
    setAside: jest.fn(),
    remove: jest.fn(),
    cleanUp: jest.fn(),
    undo: jest.fn(),
    undoLastChange: jest.fn(),
    apply: jest.fn(),
  };
}

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map(node => ([] as unknown[]).concat(node.props.children).filter(child => typeof child === 'string' || typeof child === 'number').join(''))
    .join('|');
}

const noEditing = () => undefined;
/** No thinking pages: their part of the panel has its own tests (thinking.test.tsx). */
const thinking = {about: () => [], open: [], busy: false} as never;

const press = (tree: renderer.ReactTestRenderer, label: string) =>
  act(() => tree.root.find(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function').props.onPress());
const pressText = (tree: renderer.ReactTestRenderer, label: string) =>
  act(() =>
    tree.root
      .find(node => typeof node.props.onPress === 'function' && node.findAllByType(Text).some(text => text.props.children === label))
      .props.onPress(),
  );

const ESSAY = ['# Paper', 'Keyboard is fast.', '## Fluency', 'Cost.', '# Pen', 'Memory.'];

describe('Paragraph panel', () => {
  it('shows the paragraph and sets its status at once and its level as a plan', () => {
    const outline = fakeOutline(ESSAY);
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ParagraphPanel thinking={thinking} onMoved={noEditing} outline={outline} page={0} numInPage={1} disabled={false} editing={false} onEditing={noEditing} />);
    });
    expect(texts(tree.root)).toContain('Paragraph · page 1');
    expect(texts(tree.root)).toContain('Keyboard is fast.');
    pressText(tree, '● Final');
    expect(outline.setStatus).toHaveBeenCalledWith(expect.objectContaining({numInPage: 1}), 'final');
    press(tree, 'Heading level 2');
    expect(outline.setLevel).toHaveBeenCalledWith(outline.blocks?.[1].key, 2, false);
  });

  it('asks how the subheadings change for a heading that has some', () => {
    const outline = fakeOutline(ESSAY);
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ParagraphPanel thinking={thinking} onMoved={noEditing} outline={outline} page={0} numInPage={0} disabled={false} editing={false} onEditing={noEditing} />);
    });
    press(tree, 'Heading level 2');
    expect(outline.setLevel).not.toHaveBeenCalled();
    expect(texts(tree.root)).toContain('It has 1 subheading: how should they change?');
    press(tree, 'With its subheadings');
    expect(outline.setLevel).toHaveBeenCalledWith(outline.blocks?.[0].key, 2, true);
  });

  it('names what a planned level waits for and applies only when nothing is in the way', () => {
    const blocks = fakeOutline(ESSAY).blocks ?? [];
    const plan: PlannedChange[] = [{kind: 'level', key: blocks[1].key, level: 2, withSubheadings: false}];
    const blocked = fakeOutline(ESSAY, plan, {blockers: [{page: 0, kind: 'edits', reason: 'has 2 edits waiting: apply or drop them first'}], pages: [0]} as never);
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ParagraphPanel thinking={thinking} onMoved={noEditing} outline={blocked} page={0} numInPage={1} disabled={false} editing={false} onEditing={noEditing} />);
    });
    expect(texts(tree.root)).toContain('Not yet: page 1 has 2 edits waiting');
    const free = fakeOutline(ESSAY, plan, {blockers: [], pages: [0, 1]} as never);
    act(() => tree.update(<ParagraphPanel thinking={thinking} onMoved={noEditing} outline={free} page={0} numInPage={1} disabled={false} editing={false} onEditing={noEditing} />));
    expect(texts(tree.root)).toContain('Apply rebuilds 2 pages.');
    pressText(tree, 'Apply');
    expect(free.apply).toHaveBeenCalled();
    pressText(tree, 'Cancel');
    expect(free.undo).toHaveBeenCalledWith(blocks[1].key);
  });
});

describe('Paragraph panel: a heading edited in place', () => {
  const show = (outline: Outline, editing: boolean, onEditing = jest.fn(), numInPage = 0) => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ParagraphPanel thinking={thinking} onMoved={noEditing} outline={outline} page={0} numInPage={numInPage} disabled={false} editing={editing} onEditing={onEditing} />);
    });
    return tree;
  };
  const type = (tree: renderer.ReactTestRenderer, text: string) =>
    act(() => tree.root.findByProps({accessibilityLabel: 'Text of the heading'}).props.onChangeText(text));

  it('shows the text without #s, with Edit; a paragraph has no Edit', () => {
    const onEditing = jest.fn();
    const tree = show(fakeOutline(ESSAY), false, onEditing);
    expect(texts(tree.root).split('|')).toEqual(expect.arrayContaining(['Paper', 'Edit']));
    pressText(tree, 'Edit');
    expect(onEditing).toHaveBeenCalledWith(true);
    expect(texts(show(fakeOutline(ESSAY), false, onEditing, 1).root).split('|')).not.toContain('Edit');
  });

  it('plans one line without #s with Done, nothing for an empty field, and takes the old text as an undo', () => {
    const outline = fakeOutline(ESSAY);
    const key = outline.blocks?.[0].key;
    const tree = show(outline, true);
    type(tree, '## The long\npaper ');
    pressText(tree, 'Done');
    expect(outline.setText).toHaveBeenCalledWith(key, 'The long paper');
    type(tree, '  ');
    pressText(tree, 'Done');
    type(tree, '## ');
    pressText(tree, 'Done');
    expect(outline.setText).toHaveBeenCalledTimes(1);
    type(tree, 'Paper');
    pressText(tree, 'Done');
    expect(outline.undo).toHaveBeenCalledWith(key, 'text');
  });

  it('shows a planned text with the old one, and forgets it when the panel closes', () => {
    const key = fakeOutline(ESSAY).blocks?.[0].key as string;
    const outline = fakeOutline(ESSAY, [{kind: 'text', key, text: 'Essay'}], {blockers: [], pages: [0]} as never);
    const tree = show(outline, false);
    expect(texts(tree.root).split('|')).toEqual(expect.arrayContaining(['Essay', 'Was “Paper”', 'Apply rebuilds 1 page.']));
    act(() => tree.unmount());
    expect(outline.undo).toHaveBeenCalledWith(key);
  });
});

describe('Paragraph panel: a planned level never waits unseen', () => {
  const blocks = fakeOutline(ESSAY).blocks ?? [];
  const plan: PlannedChange[] = [{kind: 'level', key: blocks[1].key, level: 2, withSubheadings: false}];

  it('forgets the level it planned when it closes or another paragraph opens', () => {
    const outline = fakeOutline(ESSAY, plan, {blockers: [], pages: [0]} as never);
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ParagraphPanel thinking={thinking} onMoved={noEditing} outline={outline} page={0} numInPage={1} disabled={false} editing={false} onEditing={noEditing} />);
    });
    act(() => tree.update(<ParagraphPanel thinking={thinking} onMoved={noEditing} outline={outline} page={0} numInPage={3} disabled={false} editing={false} onEditing={noEditing} />));
    expect(outline.undo).toHaveBeenCalledWith(blocks[1].key);
  });

  it('keeps it while it is being applied, and forgets nothing it did not plan', () => {
    const applying = {...fakeOutline(ESSAY, plan, {blockers: [], pages: [0]} as never), busy: true};
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ParagraphPanel thinking={thinking} onMoved={noEditing} outline={applying} page={0} numInPage={1} disabled={false} editing={false} onEditing={noEditing} />);
    });
    act(() => tree.unmount());
    expect(applying.undo).not.toHaveBeenCalled();
    const other = fakeOutline(ESSAY, plan, {blockers: [], pages: [0]} as never);
    act(() => {
      tree = renderer.create(<ParagraphPanel thinking={thinking} onMoved={noEditing} outline={other} page={0} numInPage={3} disabled={false} editing={false} onEditing={noEditing} />);
    });
    act(() => tree.unmount());
    expect(other.undo).not.toHaveBeenCalled();
  });

  it('offers the page whose edits are in the way', () => {
    const blocked = fakeOutline(ESSAY, plan, {blockers: [{page: 0, kind: 'edits', reason: 'has 2 edits waiting'}], pages: [0]} as never);
    const onReviewPage = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ParagraphPanel thinking={thinking} onMoved={noEditing} outline={blocked} page={0} numInPage={1} disabled={false} editing={false} onEditing={noEditing} onReviewPage={onReviewPage} />);
    });
    pressText(tree, 'Review page 1 ›');
    expect(onReviewPage).toHaveBeenCalledWith(0);
  });
});

describe('Contents panel', () => {
  const show = (lines: string[], page: number, height: number, onPage = jest.fn()) => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ContentsPanel outline={fakeOutline(lines)} page={page} disabled={false} onPage={onPage} />);
    });
    const box = tree.root.findAll(node => node.type === View && typeof node.props.onLayout === 'function')[0];
    act(() => box.props.onLayout({nativeEvent: {layout: {x: 0, y: 0, width: 280, height}}}));
    return tree;
  };
  const rows = (tree: renderer.ReactTestRenderer) =>
    tree.root.findAll(node => node.type === Pressable && / page \d+$/.test(String(node.props.accessibilityLabel))).length;

  it('lists the headings with their pages and goes to a page', () => {
    const onPage = jest.fn();
    const tree = show(ESSAY, 1, 800, onPage);
    const shown = texts(tree.root);
    expect(shown).toContain('Paper');
    expect(shown).toContain('Fluency');
    expect(shown).toContain('Pen');
    press(tree, 'Pen, page 2');
    expect(onPage).toHaveBeenCalledWith(1);
  });

  it('shows as many lines as the panel holds, opens on the page shown and turns with ‹ ›', () => {
    const long = Array.from({length: 30}, (_, index) => `# Part ${index + 1}`);
    expect(rows(show(long, 0, 800))).toBe(20);
    const low = show(long, 0, 400);
    expect(rows(low)).toBe(10);
    expect(texts(low.root)).toContain('Part 1|');
    press(low, 'Next page');
    expect(texts(low.root)).toContain('Part 11|');
    // Page 2 of the note holds Part 5 to 30: its last line is on the list's last part.
    expect(texts(show(long, 1, 400).root)).toContain('Part 30|');
  });
});
