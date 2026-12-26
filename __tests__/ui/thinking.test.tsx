// Thinking pages in the card (technical-design-thinking-pages.md §3): the choice and question before a
// text moves, a section's list in its panel, the Thinking tab, and the hook that ties them to the note.
import React from 'react';
import {Text} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import {formatBlockTag, type BlockTag} from '../../src/domain/blockTag';
import type {ScannedLink, ScannedTextBox} from '../../src/domain/exportClassification';
import {buildOutline} from '../../src/domain/outlineModel';
import type {Outline} from '../../src/screens/manuscript/outline/useOutline';
import MoveToThinkingPage from '../../src/screens/manuscript/review/panel/MoveToThinkingPage';
import ThinkingLinks from '../../src/screens/manuscript/review/panel/ThinkingLinks';
import ThinkingTab from '../../src/screens/manuscript/thinking/ThinkingTab';
import {useThinking, type Thinking} from '../../src/screens/manuscript/thinking/useThinking';
import type {ManuscriptReview} from '../../src/screens/manuscript/useManuscriptReview';

jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
const mockMove = jest.fn(async () => ({message: 'Moved.', problem: false}));
const mockLink = jest.fn(async () => ({message: 'Linked.', problem: false}));
const mockPlace = jest.fn(async (): Promise<unknown> => ({top: 500}));
jest.mock('../../src/actions/thinkingPages', () => ({
  moveToThinkingPage: (...args: unknown[]) => mockMove(...(args as [])),
  linkToThinkingPage: (...args: unknown[]) => mockLink(...(args as [])),
  checkThinkingPlace: (...args: unknown[]) => mockPlace(...(args as [])),
}));
const mockSync = jest.fn(async () => 1);
jest.mock('../../src/actions/ownElements', () => ({syncLinks: () => mockSync()}));

const rect = {left: 100, top: 100, right: 900, bottom: 160};
const item = (page: number, numInPage: number, text: string, tag: BlockTag | null = null): ScannedTextBox =>
  ({page, numInPage, text, rect, userData: tag ? formatBlockTag(tag) : null}) as ScannedTextBox;
const ITEMS = [
  item(0, 1, '# The first steps', {v: 1, id: 'h'}),
  item(0, 2, 'A will grows.', {v: 1, id: 'p'}),
  item(1, 1, 'T1 · The first steps', {v: 1, id: 't1', k: 'a', t: 1}),
  item(3, 1, 'T2 · Scraps', {v: 1, id: 't2', k: 'a', t: 2}),
];
const link = (page: number, to: string, destPage: number, text: string): ScannedLink => ({page, numInPage: 9, to, rect, destPage, text});
const LINKS = [link(1, 'h', 0, 'The first steps · p. 1'), link(1, 'gone', 4, 'Old one · p. 5')];

const outlineWith = (statuses = {}): Outline =>
  ({
    blocks: buildOutline(ITEMS, statuses, {}),
    links: LINKS,
    loading: false,
    busy: false,
    status: null,
    load: jest.fn(),
    clear: jest.fn(),
    setStatus: jest.fn(),
  }) as unknown as Outline;

/** The Review runs a write at once here; its real order is `useReviewWrites`'. */
const changeNote = jest.fn((change: Parameters<ManuscriptReview['changeNote']>[0]) => {
  void change.write(() => undefined);
  change.onDone();
});
const review = {note: {notePath: '/n.note', pageCount: 4, currentPage: 2}, loading: false, busy: false, checking: [], changeNote} as unknown as ManuscriptReview;
const goToPage = jest.fn();
const onChanged = jest.fn();

/** Draws what `children` makes of the hook's answer. */
async function draw(outline: Outline, children: (thinking: Thinking) => React.ReactNode) {
  const Host = () => <>{children(useThinking({review, outline, onChanged, onGoToPage: goToPage}))}</>;
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<Host />);
  });
  // The lists measure themselves: give them room.
  await act(async () => {
    tree.root
      .findAll(node => typeof node.type === 'string' && typeof node.props.onLayout === 'function')
      .forEach(node => node.props.onLayout({nativeEvent: {layout: {x: 0, y: 0, width: 600, height: 900}}}));
  });
  return tree;
}

const words = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll(node => node.type === Text).map(node => ([] as unknown[]).concat(node.props.children).join(''));
const button = (tree: renderer.ReactTestRenderer, label: string): ReactTestInstance =>
  tree.root.findAll(node => typeof node.props.onPress === 'function' && (node.props.accessibilityLabel === label || node.props.label === label))[0];
const press = (tree: renderer.ReactTestRenderer, label: string) => act(async () => button(tree, label).props.onPress());

beforeEach(() => jest.clearAllMocks());

describe('Move to a thinking page', () => {
  const comment = {kind: 'comment' as const, id: 'c1', text: 'What is responsibility?'};
  const show = (outline: Outline, onMoved = jest.fn(), onCancel = jest.fn()) =>
    draw(outline, thinking => (
      <MoveToThinkingPage thinking={thinking} source={comment} place={outline.blocks?.[1] ?? null} from={0} onMoved={onMoved} onCancel={onCancel} />
    ));

  it('offers a new page first and says what will happen', async () => {
    const outline = outlineWith();
    const onMoved = jest.fn();
    const tree = await show(outline, onMoved);
    expect(words(tree)).toEqual(expect.arrayContaining(['New page: T3 · The first steps', 'T1 · The first steps', 'T2 · Scraps']));
    expect(words(tree).join(' ')).toContain('on a new page at the end of the note. The handwriting of the comment and its sign go from page 1.');
    await press(tree, 'Move');
    expect(mockMove).toHaveBeenCalledWith(
      expect.objectContaining({target: {number: 3, name: 'T3 · The first steps'}, source: comment, home: outline.blocks?.[0], pageCount: 4}),
      expect.anything(),
    );
    expect(outline.clear).toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalled();
    expect(onMoved).toHaveBeenCalled();
  });

  it('looks at an open page before it offers to move there', async () => {
    let answer: (place: unknown) => void = () => undefined;
    mockPlace.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
    const tree = await show(outlineWith());
    await press(tree, 'T1 · The first steps');
    expect(words(tree)).toContain('Looking at T1 · The first steps…');
    expect(button(tree, 'Move').props.disabled).toBe(true);
    await act(async () => answer({newPage: 'content'}));
    expect(words(tree).join(' ')).toContain('on a new page after page 3, because that page has handwriting or pictures');
    await press(tree, 'Move');
    expect(changeNote).toHaveBeenCalledWith(expect.objectContaining({pages: [0, 2]}));
    expect(mockMove).toHaveBeenCalledWith(expect.objectContaining({target: expect.objectContaining({number: 1})}), expect.anything());
  });

  it('leaves out archived pages, and cancels without writing', async () => {
    const onCancel = jest.fn();
    const tree = await show(outlineWith({t1: 'final'}), jest.fn(), onCancel);
    expect(words(tree)).not.toContain('T1 · The first steps');
    await press(tree, 'Cancel');
    expect(onCancel).toHaveBeenCalled();
    expect(changeNote).not.toHaveBeenCalled();
  });
});

describe("a section's thinking pages", () => {
  const show = (outline: Outline, onMove: (() => void) | null, at = 0) =>
    draw(outline, thinking => <ThinkingLinks thinking={thinking} block={(outline.blocks ?? [])[at]} disabled={false} onMove={onMove} />);

  it('lists the ones it is on, and links it on another', async () => {
    const outline = outlineWith();
    const tree = await show(outline, null);
    expect(words(tree)).toEqual(expect.arrayContaining(['T1 · The first steps', 'Go to the page ›', 'New thinking page']));
    expect(words(tree)).not.toContain('T2 · Scraps');
    expect(words(tree)).not.toContain('Move to a thinking page ›');
    await press(tree, 'Go to T1 · The first steps');
    expect(goToPage).toHaveBeenCalledWith(1);
    expect(mockSync).not.toHaveBeenCalled();
    await press(tree, 'Link to a thinking page…');
    await press(tree, 'Link to T2 · Scraps');
    expect(mockLink).toHaveBeenCalledWith(expect.objectContaining({home: outline.blocks?.[0], target: expect.objectContaining({number: 2})}));
  });

  it('asks before it makes a new page', async () => {
    const outline = outlineWith();
    const onMove = jest.fn();
    const tree = await show(outline, onMove, 1);
    await press(tree, 'Move to a thinking page ›');
    expect(onMove).toHaveBeenCalled();
    await press(tree, 'New thinking page');
    expect(mockMove).not.toHaveBeenCalled();
    await press(tree, 'Make the page');
    expect(mockMove).toHaveBeenCalledWith(expect.objectContaining({source: null, target: {number: 3, name: 'T3 · The first steps'}, home: outline.blocks?.[1]}), expect.anything());
  });

  it('puts the links right before it goes to a page whose sections moved', async () => {
    const outline = {...outlineWith(), links: [link(1, 'h', 5, 'The first steps · p. 6')]};
    const tree = await show(outline, null);
    await press(tree, 'Go to T1 · The first steps');
    expect(mockSync).toHaveBeenCalled();
    expect(goToPage).toHaveBeenCalledWith(1);
  });
});

describe('Thinking tab', () => {
  const show = (outline: Outline, onReviewPage = jest.fn()) =>
    draw(outline, thinking => <ThinkingTab thinking={thinking} outline={outline} openedOn={2} onReviewPage={onReviewPage} />);

  it('lists pages with their sections, archives one and leads to both', async () => {
    const outline = outlineWith();
    const onReviewPage = jest.fn();
    const tree = await show(outline, onReviewPage);
    expect(words(tree)).toEqual(
      expect.arrayContaining(['T1 · The first steps', 'pages 2–3', 'The first steps · p. 1', 'Old one: section not found', 'T2 · Scraps', 'page 4', 'No linked section']),
    );
    await press(tree, 'Show The first steps in the Review');
    expect(onReviewPage).toHaveBeenCalledWith(0);
    await act(async () => tree.root.findAll(node => node.props.accessibilityLabel === 'Archived' && node.props.onPress)[0].props.onPress());
    expect(outline.setStatus).toHaveBeenCalledWith(outline.blocks?.[2], 'final');
  });

  it('says how to start when there are none', async () => {
    const tree = await show({...outlineWith(), blocks: []});
    expect(words(tree)).toContain('No thinking pages yet');
  });
});

it('reads the outline by itself once the Review is done, but not again after an error', async () => {
  jest.useFakeTimers();
  const unread = {...outlineWith(), blocks: null};
  await draw(unread, () => null);
  act(() => jest.advanceTimersByTime(2000));
  expect(unread.load).toHaveBeenCalledTimes(1);
  const failed = {...unread, load: jest.fn(), status: {kind: 'error' as const, text: 'No.'}};
  await draw(failed, () => null);
  act(() => jest.advanceTimersByTime(5000));
  expect(failed.load).not.toHaveBeenCalled();
  jest.useRealTimers();
});
