import React from 'react';
import {Text, TextInput} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {clearChangesForTests} from '../../src/actions/note/changeNote';
import {clearNotesForTests} from '../../src/actions/note/noteStore';
import ManuscriptScreen from '../../src/screens/manuscript/ManuscriptScreen';
import PageBody from '../../src/screens/manuscript/review/PageBody';
import ReviewTab from '../../src/screens/manuscript/review/ReviewTab';
import {updateSettings} from '../../src/storage/settingsFile';
import {essay, type ExampleNote} from './exampleNotes';
import {box, noteNow, setNote, state, stroke, textsNow} from './fakeNote';

jest.mock('sn-plugin-lib', () => require('./fakeNote').fakeSdk);
jest.mock('react-native-fs', () => require('./fakeNote').fakeFs);
jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
jest.mock('../../src/actions/fontChoices', () => ({listFonts: async () => ({noteFonts: [], bundled: []})}));
jest.mock('../../src/supernote/textboxMetrics', () => ({
  ...jest.requireActual('../../src/supernote/textboxMetrics'),
  measureTextboxHeight: async (text: string) => 50 * text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 40)), 0),
}));

/** The typing screen on the whole card, on a note in memory (technical-design-typing-screen.md §4, §5). */

let tree: renderer.ReactTestRenderer;
let open: () => void = () => undefined;

const review = () => tree.root.findByType(ReviewTab).props as React.ComponentProps<typeof ReviewTab>;
const words = () => tree.root.findAll(node => node.type === Text).map(node => ([] as unknown[]).concat(node.props.children).join(''));
const buttons = (label: string) => tree.root.findAll(node => typeof node.props.onPress === 'function' && node.props.label === label);
const press = (label: string) => act(async () => buttons(label)[0].props.onPress());
const settle = (ms = 3000) => act(async () => jest.advanceTimersByTimeAsync(ms));
const fields = () => tree.root.findAllByType(TextInput);
const type = (text: string) => act(async () => fields()[0].props.onChangeText(text));
/** What the Review puts under the page's text. */
const foot = () => tree.root.findByType(PageBody).props.foot as React.ReactElement<{onPress: () => void; disabled: boolean}>;
const panelOf = async (text: string) => {
  const at = review().outline.blocks?.find(item => item.text === text);
  await act(async () => review().nav.open({kind: 'paragraph', page: at?.page ?? -1, numInPage: at?.numInPage ?? -1}));
};
const showPage = (page: number) => act(async () => review().nav.showPage(page));

async function start(note: () => ExampleNote | ExampleNote['pages']): Promise<void> {
  clearChangesForTests();
  clearNotesForTests();
  const made = note();
  const {pages, files} = Array.isArray(made) ? {pages: made, files: {}} : made;
  setNote(pages, files);
  updateSettings(settings => ({...settings, onboarding: {seen: true}}));
  await act(async () => {
    tree = renderer.create(<ManuscriptScreen onClose={jest.fn()} />);
  });
  await settle(6000);
  await layOut();
}
/** The page is drawn, with its panel, once its room and the lines of its text are known. */
async function layOut(): Promise<void> {
  const body = () => tree.root.findByType(PageBody);
  await act(async () => body().findAll(node => !!node.props.onLayout)[0].props.onLayout({nativeEvent: {layout: {width: 900, height: 1000}}}));
  await act(async () =>
    body()
      .findAll(node => node.type === Text && !!node.props.onTextLayout)
      .forEach((node, index) => {
        node.props.onTextLayout({nativeEvent: {lines: [{text: 'A line', y: 0, height: 30}]}});
        node.props.onLayout({nativeEvent: {layout: {x: 0, y: index * 42, width: 400, height: 30}}});
      }),
  );
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(async () => {
  open();
  await act(async () => tree.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const short = () => [[box('# Start', 200), box('One.', 300), box('Two.', 400)], [box('Next.', 200)]];

describe('typing from a paragraph', () => {
  it('shows what is around it, writes the text with Apply and says so in the Review', async () => {
    await start(short);
    await panelOf('Two.');
    await press('Type from here ›');
    expect(fields()[0].props.defaultValue).toBe('Two.');
    expect(words()).toEqual(expect.arrayContaining(['Page 1', '# Start', 'One.', 'Next on page 2', 'Next.']));
    expect(words()).not.toContain('Two.');
    expect(buttons('Apply')[0].props.disabled).toBe(true);
    await type('Two, too.\nThree.');
    await press('Apply');
    await settle();
    expect(fields()).toHaveLength(0);
    expect(textsNow()).toEqual(expect.arrayContaining(['Two, too.', 'Three.', 'Next.']));
    expect(words()).toContain('Page 1 is updated.');
  });

  it('tells while typing that a new page is needed, and offers to show it', async () => {
    await start(() => [[box('One.', 200), box('Two.', 400), box('Low.', 1150)], [box('Next.', 200)]]);
    await panelOf('Two.');
    await press('Type from here ›');
    await type(`Two.\n${'x'.repeat(600)}`);
    expect(words()).toContain('Next on page 1');
    await settle(1500);
    expect(words()).toContain('Next · moves to a new page 2');
    await press('Apply');
    await settle(6000);
    expect(state.pages).toHaveLength(3);
    expect(words().join(' ')).toContain('Page 1 is updated. 1 paragraph is on the new page 2.');
    await press('Show page 2');
    expect(review().nav.page).toBe(1);
  });
});

describe('Discard', () => {
  it('asks only when something was typed, and leaves the note alone', async () => {
    await start(short);
    const before = noteNow();
    await panelOf('Two.');
    await press('Type from here ›');
    await press('Discard…');
    expect(fields()).toHaveLength(0);
    await layOut();
    await press('Type from here ›');
    await type('Other.');
    await press('Discard…');
    expect(words()).toContain('Discard what you typed?');
    await press('Keep typing');
    expect(fields()).toHaveLength(1);
    await press('Discard…');
    await press('Discard');
    expect(fields()).toHaveLength(0);
    expect(noteNow()).toEqual(before);
  });
});

describe('where new text starts', () => {
  it('is under a heading', async () => {
    await start(essay);
    await panelOf('## Methods');
    await press('Type below ›');
    expect(fields()[0].props.defaultValue).toBe('');
    // Empty lines are no text yet.
    await type('\n');
    expect(buttons('Apply')[0].props.disabled).toBe(true);
    await type('\nNew.');
    expect(buttons('Apply')[0].props.disabled).toBe(false);
  });

  it('is under the page\'s last paragraph', async () => {
    await start(short);
    await act(async () => foot().props.onPress());
    expect(fields()[0].props.defaultValue).toBe('');
    expect(words()).toEqual(expect.arrayContaining(['Two.', 'Next on page 2']));
  });

  it('is an empty page', async () => {
    await start(() => [[box('One.', 200)], []]);
    await showPage(1);
    await settle();
    await act(async () => tree.root.findByType(PageBody).findAll(node => node.props.label === 'Type here ›' && node.props.onPress)[0].props.onPress());
    await type('A thought.');
    await press('Apply');
    await settle();
    expect(state.pages[1].map(element => element.textBox.textContentFull)).toEqual(['A thought.']);
  });

  it('is not above handwriting: the panel says why', async () => {
    await start(() => [[box('One.', 200), box('Two.', 400), stroke(300, 700, 400, 200)]]);
    await act(async () => foot().props.onPress());
    await settle();
    expect(fields()).toHaveLength(0);
    expect(words().join(' ')).toContain('Handwriting');
  });
});

describe('text NOTE refuses', () => {
  it('comes back to the typing screen with the reason', async () => {
    await start(short);
    const before = noteNow();
    await panelOf('Two.');
    await press('Type from here ›');
    await type('Two.\nMy words.');
    state.failAt = 1;
    state.gate = new Promise(resolve => (open = resolve));
    await press('Apply');
    expect(fields()).toHaveLength(0);
    open();
    await settle();
    expect(noteNow()).toEqual(before);
    expect(fields()[0].props.defaultValue).toBe('Two.\nMy words.');
    expect(tree.root.findAll(node => node.props.status?.kind === 'error').length).toBeGreaterThan(0);
    // It can be sent as it is.
    await press('Apply');
    await settle();
    expect(textsNow()).toContain('My words.');
  });
});
