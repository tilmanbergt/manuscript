import React from 'react';
import {Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {clearChangesForTests} from '../../src/actions/note/changeNote';
import {clearNotesForTests} from '../../src/actions/note/noteStore';
import ManuscriptScreen from '../../src/screens/manuscript/ManuscriptScreen';
import ReviewTab from '../../src/screens/manuscript/review/ReviewTab';
import StatusLine, {RESULT_SHOWN_MS} from '../../src/ui/StatusLine';
import {updateSettings} from '../../src/storage/settingsFile';
import {essay, linkedFile, type ExampleNote} from './exampleNotes';
import {box, setNote, state, stroke, textsNow} from './fakeNote';

/** Text measured without the native module: one line, every letter as wide as the next. */
jest.mock('../../src/supernote/textboxMetrics', () => ({
  ...jest.requireActual('../../src/supernote/textboxMetrics'),
  measureDetailedTextLayout: async (text: string, width: number, fontSize: number) => {
    const letter = 14;
    const height = 44;
    const right = text.length * letter;
    const words = [...text.matchAll(/\S+/g)].map(({0: word, index: from = 0}) => ({
      start: from,
      end: from + word.length,
      tokenStart: from,
      tokenEnd: from + word.length,
      lineIndex: 0,
      text: word,
      left: from * letter,
      right: (from + word.length) * letter,
      top: 0,
      bottom: height,
      width: word.length * letter,
      height,
      centerX: (from + word.length / 2) * letter,
      centerY: height / 2,
      charEdges: Array.from({length: word.length + 1}, (_, index) => (from + index) * letter),
    }));
    const line = {index: 0, start: 0, end: text.length, left: 0, right, top: 0, bottom: height, baseline: 34, width: right};
    return {
      text,
      requestedWidth: width,
      requestedFontSize: fontSize,
      includePad: true,
      typefaceStatus: 'loaded',
      layoutHeight: height,
      lineCount: 1,
      maxLineWidth: right,
      lines: [line],
      words,
    };
  },
}));

jest.mock('sn-plugin-lib', () => require('./fakeNote').fakeSdk);
jest.mock('react-native-fs', () => require('./fakeNote').fakeFs);
jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
jest.mock('../../src/actions/fontChoices', () => ({listFonts: async () => ({noteFonts: [], bundled: []})}));

/** The whole card on a note in memory while NOTE is slow or refuses (technical-design-note-model.md §13.5). */

const onClose = jest.fn();
let tree: renderer.ReactTestRenderer;
let open: () => void = () => undefined;

const tab = () => tree.root.findByType(ReviewTab).props as React.ComponentProps<typeof ReviewTab>;
const words = () => tree.root.findAll(node => node.type === Text).map(node => ([] as unknown[]).concat(node.props.children).join(''));
const button = (label: string) => tree.root.findAll(node => typeof node.props.onPress === 'function' && (node.props.label === label || node.props.accessibilityLabel === label))[0];
const press = (label: string) => act(async () => button(label).props.onPress());
const settle = (ms = 3000) => act(async () => jest.advanceTimersByTimeAsync(ms));
const block = (text: string) => tab().outline.blocks?.find(item => item.text === text);
const pageTexts = (page: number) => {
  const reading = tab().review.pages[page];
  return reading?.state === 'read' ? reading.preview.pageText?.textboxes.map(item => item.text) : reading?.state;
};

async function start(note: () => ExampleNote): Promise<void> {
  clearChangesForTests();
  clearNotesForTests();
  const {pages, files} = note();
  setNote(pages, files);
  updateSettings(settings => ({...settings, onboarding: {seen: true}}));
  await act(async () => {
    tree = renderer.create(<ManuscriptScreen onClose={onClose} />);
  });
  await settle(6000);
  expect(tab().outline.blocks).not.toBeNull();
}

/** NOTE answers no changing call until `open()`. */
function slowNote(): void {
  state.gate = new Promise(resolve => (open = resolve));
}

async function rename(from: string, to: string): Promise<void> {
  await act(async () => tab().outline.setText(block(from)?.key ?? '', to));
  await settle(50);
  await act(async () => tab().outline.apply());
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(async () => {
  open();
  await act(async () => tree.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('a heading', () => {
  it('has its new text in the outline and on the page before NOTE wrote anything', async () => {
    await start(essay);
    slowNote();
    await rename('# The first steps', 'First steps');
    expect(state.changes).toBe(0);
    expect(block('# First steps')).toBeDefined();
    expect(pageTexts(0)).toContain('# First steps');
    expect(words()).toContain('Saving…');
    // The next one doesn't wait, on the same page either.
    await rename('# First steps', 'Steps');
    expect(pageTexts(0)).toContain('# Steps');
    expect(words()).toContain('Saving 2 changes…');
    open();
    await settle();
    expect(textsNow()).toContain('# Steps');
    expect(words()).not.toContain('Saving…');
    expect(words().join(' ')).toMatch(/1 heading/);
    expect(tab().review.saving.size).toBe(0);
    expect(pageTexts(0)).toContain('# Steps');
  });
});

describe('a change NOTE refuses', () => {
  it('gives the old text back and offers to try again', async () => {
    await start(essay);
    state.failAt = 1;
    slowNote();
    await rename('# The first steps', 'First steps');
    expect(pageTexts(0)).toContain('# First steps');
    open();
    await settle();
    expect(pageTexts(0)).toContain('# The first steps');
    expect(block('# The first steps')).toBeDefined();
    expect(textsNow()).toContain('# The first steps');
    await press('Try again');
    await settle();
    expect(textsNow()).toContain('# First steps');
    expect(pageTexts(0)).toContain('# First steps');
    expect(button('Try again')).toBeUndefined();
  });
});

describe('Close', () => {
  it('waits until the note is written, and closes by itself', async () => {
    await start(essay);
    slowNote();
    await rename('# The first steps', 'First steps');
    await press('Close');
    expect(onClose).not.toHaveBeenCalled();
    expect(words().join(' ')).toContain('Saving, then closing…');
    open();
    await settle();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(textsNow()).toContain('# First steps');
  });

  it('stays when the change was refused', async () => {
    await start(essay);
    state.failAt = 1;
    slowNote();
    await rename('# The first steps', 'First steps');
    await press('Close');
    open();
    await settle();
    expect(onClose).not.toHaveBeenCalled();
    expect(button('Try again')).toBeDefined();
    await press('Close');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lets the user go when NOTE never answers', async () => {
    await start(essay);
    slowNote();
    await rename('# The first steps', 'First steps');
    await press('Close');
    await settle(21000);
    await press('Close anyway');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is at once when nothing is written', async () => {
    await start(essay);
    await press('Close');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the linked file', () => {
  const file = () => [...state.files].find(([path]) => path.endsWith('.txt') && !path.startsWith('/plugin'))?.[1] ?? '';

  it('is written once, after the last of several changes, and before the card closes', async () => {
    await start(linkedFile);
    const written: string[] = [];
    const set = state.files.set.bind(state.files);
    jest.spyOn(state.files, 'set').mockImplementation((path, text) => {
      if (!path.startsWith('/plugin') && path.includes('.txt')) {
        written.push(path);
      }
      return set(path, text);
    });
    const [heading] = tab().outline.blocks?.filter(item => item.kind === 'heading') ?? [];
    slowNote();
    await rename(heading.text, 'One');
    await rename('# One', 'Two');
    await press('Close');
    expect(file()).not.toContain('# Two');
    open();
    await settle();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(file()).toContain('# Two');
    expect(written.length).toBeGreaterThan(0);
    expect(new Set(written).size).toBe(written.length);
  });
});

describe('a new thinking page', () => {
  it('is there at once, at the note’s end, and goes again when NOTE refuses it', async () => {
    await start(essay);
    slowNote();
    state.failAt = 1;
    state.failure = 'ignore';
    const heading = block('# The first steps');
    await act(async () => heading && tab().thinking.make(heading));
    expect(tab().thinking.open.map(page => [page.name, page.page])).toEqual([['T1 · The first steps', 3]]);
    expect(tab().review.note?.pageCount).toBe(4);
    await act(async () => tab().nav.showPage(3));
    expect(pageTexts(3)).toEqual(['T1 · The first steps']);
    expect(tab().thinking.open[0].sections).toEqual([expect.objectContaining({title: 'The first steps', page: 0})]);
    open();
    await settle();
    expect(tab().thinking.open).toEqual([]);
    expect(tab().review.note?.pageCount).toBe(3);
    expect(tab().nav.page).toBe(2);
    await press('Try again');
    await settle();
    expect(state.pages).toHaveLength(4);
    expect(tab().thinking.open.map(page => page.name)).toEqual(['T1 · The first steps']);
    expect(tab().thinking.open[0].sections).toHaveLength(1);
  });
});

describe('Clean up layout', () => {
  it('holds the Review only while pages get other numbers, then opens it anew', async () => {
    await start(essay);
    slowNote();
    await act(async () => tab().outline.cleanUp({kind: 'note'}));
    await settle(50);
    await act(async () => tab().outline.apply());
    const pages = tab().review.busy;
    open();
    await settle(6000);
    expect(pages).toBe(state.pages.length !== 3);
    expect(tab().review.busy).toBe(false);
    expect(tab().review.loading).toBe(false);
    expect(tab().review.note?.pageCount).toBe(state.pages.length);
    expect(tab().review.saving.size).toBe(0);
    for (let page = 0; page < state.pages.length; page++) {
      expect([pageTexts(page)].flat().sort()).toEqual(state.pages[page].filter(element => element.type === 500).map(element => element.textBox.textContentFull).sort());
    }
  });
});

describe('Apply in the Review', () => {
  /** A paragraph with a strike over its second word, and one below. */
  const struck = (text: string): ExampleNote['pages'][number] => {
    const points = [{x: 172, y: 324}, {x: text.startsWith('One') ? 219 : 246, y: 324}];
    return [box(text, 300), {...stroke(172, 319, 47, 10), type: 700, geometry: {type: 'straightLine', points}}, box('Below it.', 500)];
  };
  const twoPages = () => ({pages: [struck('One two three four.'), struck('Five sixes seven.')]});
  const ready = () => tab().review.view.plans.map(plan => plan.page);

  it('shows the page as applied at once, and the next page can be applied while it is written', async () => {
    await start(twoPages);
    await act(async () => tab().review.readPages([1]));
    await settle();
    expect(ready()).toEqual([0, 1]);
    slowNote();
    await act(async () => tab().review.applyPage(0));
    await settle(50);
    expect(state.changes).toBe(0);
    expect(pageTexts(0)?.[0]).not.toContain('two');
    expect(tab().review.view.entries.map(entry => entry.page)).toEqual([1]);
    expect([...tab().review.saving]).toEqual([0]);
    await press('Next edits');
    await press('Apply page');
    expect(tab().review.view.entries).toEqual([]);
    open();
    await settle();
    expect(textsNow().join(' ')).not.toMatch(/two|sixes/);
    expect(tab().review.saving.size).toBe(0);
    expect(words().join(' ')).toContain('1 change applied');
  });

  /** The status line's text. */
  const said = () => tree.root.findAllByType(StatusLine)[0]?.props.status.text ?? null;

  it('has short buttons, and says the same result again after the next change', async () => {
    await start(twoPages);
    await act(async () => tab().review.readPages([1]));
    await settle();
    expect(words()).toEqual(expect.arrayContaining(['Apply all', 'Apply page']));
    await press('Apply page 1');
    await settle();
    expect(said()).toBe('1 change applied. 1 paragraph moved down.');
    await settle(RESULT_SHOWN_MS);
    expect(said()).toBeNull();
    await press('Next page with edits: 2');
    await press('Apply page 2');
    await settle();
    expect(said()).toBe('1 change applied. 1 paragraph moved down.');
    // Turning the page puts it away.
    await press('Previous page');
    expect(said()).toBeNull();
  });

  it('keeps an error when the page is turned and while the next change is written', async () => {
    await start(twoPages);
    await act(async () => tab().review.readPages([1]));
    await settle();
    state.failAt = 1;
    await press('Apply page 1');
    await settle();
    const error = said();
    expect(button('Try again')).toBeDefined();
    await press('Next page');
    expect(said()).toBe(error);
    await settle(RESULT_SHOWN_MS * 2);
    expect(said()).toBe(error);
    slowNote();
    await press('Apply page 2');
    await settle(50);
    expect(words()).toContain('Saving…');
    expect(said()).toBe(error);
    await press('Dismiss the message');
    expect(said()).toBeNull();
  });

  it('brings the marks back when NOTE refuses it', async () => {
    await start(twoPages);
    state.failAt = 1;
    await act(async () => tab().review.applyPage(0));
    await settle();
    expect(pageTexts(0)).toContain('One two three four.');
    expect(ready()).toEqual([0, 1]);
    await press('Try again');
    await settle();
    expect(textsNow().join(' ')).not.toContain('two');
    expect(ready()).toEqual([1]);
  });

  it('drops a mark at once and leaves the text', async () => {
    await start(twoPages);
    const [entry] = tab().review.view.entries;
    slowNote();
    await act(async () => tab().review.drop(0, [{markerNums: entry.change.strokes}], false));
    await settle(50);
    expect(state.changes).toBe(0);
    expect(ready()).toEqual([1]);
    open();
    await settle();
    expect(state.pages[0]).toHaveLength(2);
    expect(pageTexts(0)).toContain('One two three four.');
    expect(words().join(' ')).toContain('Dropped 1 mark.');
  });
});
