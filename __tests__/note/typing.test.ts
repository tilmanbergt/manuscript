import {typingChange, typingObstacle, typingOutcome} from '../../src/actions/typing';
import {writeChange} from '../../src/actions/note/changeNote';
import {clearNotesForTests, openNoteSession} from '../../src/actions/note/noteStore';
import {scanTextBoxes} from '../../src/actions/textboxScan';
import {buildOutline} from '../../src/domain/outlineModel';
import {startAtEnd, type TypingStart} from '../../src/domain/typingStart';
import {getSettings} from '../../src/storage/settingsFile';
import {updateFiles} from './actions';
import {essay, FILE_PATH, linkedFile, type ExampleNote} from './exampleNotes';
import {box, noteNow, NOTE_PATH, setNote, state, stroke, title} from './fakeNote';

jest.mock('sn-plugin-lib', () => require('./fakeNote').fakeSdk);
jest.mock('react-native-fs', () => require('./fakeNote').fakeFs);
jest.mock('../../src/utils/pause', () => ({pause: async () => undefined}));
/** Forty letters to a line, 50 high. */
jest.mock('../../src/supernote/textboxMetrics', () => ({
  ...jest.requireActual('../../src/supernote/textboxMetrics'),
  measureTextboxHeight: async (text: string) => 50 * text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 40)), 0),
}));

/** Typing on the fake note (technical-design-typing-screen.md §3.3). The page's text ends at 1247. */

let close = () => undefined as void;
const blocksNow = async () =>
  buildOutline((await scanTextBoxes({notePath: NOTE_PATH, currentPage: null, scope: 'wholeNote', config: getSettings().export.rules})).items, {}, {});

async function open(note: ExampleNote['pages'] | ExampleNote): Promise<void> {
  close();
  clearNotesForTests();
  const {pages, files} = Array.isArray(note) ? {pages: note, files: {}} : note;
  setNote(pages, files);
  close = openNoteSession();
}
async function start(kind: 'in' | 'after', text: string): Promise<TypingStart> {
  const block = (await blocksNow()).find(item => item.text === text);
  if (!block) {
    throw new Error(`No "${text}"`);
  }
  return {kind, block};
}
const type = async (at: TypingStart, ...paragraphs: string[]) => writeChange(typingChange(NOTE_PATH, at, paragraphs));
/** Page by page, top to bottom: "text @top". */
const pages = () =>
  state.pages.map(elements =>
    elements
      .filter(element => element.type === 500)
      .sort((a, b) => a.textBox.textRect.top - b.textBox.textRect.top || a.textBox.textRect.left - b.textBox.textRect.left)
      .map(({textBox}) => `${textBox.textContentFull.slice(0, 12)} @${textBox.textRect.top}`),
  );
const lines = (count: number) => 'x'.repeat(40 * count);

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  close();
  close = () => undefined;
  jest.restoreAllMocks();
});

describe('typing in a paragraph', () => {
  const page = () => [box('One.', 200), box('Two.', 400, {tag: '{"v":1,"id":"x-two"}'}), box('Three.', 480), box('Four.', 900)];

  it('leaves everything else where it is while there is room', async () => {
    await open([page(), [box('Next.', 200)]]);
    const {message} = await type(await start('in', 'Two.'), 'Two, too.');
    expect(pages()).toEqual([['One. @200', 'Two, too. @400', 'Three. @480', 'Four. @900'], ['Next. @200']]);
    expect(message).toBe('Page 1 is updated.');
    expect(state.calls.filter(call => /^(insert|delete)/.test(call))).toEqual([]);
  });

  it('pushes the text below only as far as needed, and keeps the paragraph\'s textbox', async () => {
    await open([page()]);
    await type(await start('in', 'Two.'), `Two. ${lines(3)}`, 'New.');
    // 4 lines, 18 apart from the new one, which is 20 above the next as Two. was.
    expect(pages()).toEqual([['One. @200', 'Two. xxxxxxx @400', 'New. @618', 'Three. @688', 'Four. @900']]);
    expect(state.pages[0].find(element => element.userData)?.textBox.textContentFull).toMatch(/^Two\. x/);
  });

  it('puts what no longer fits on a new page and leaves the next page alone', async () => {
    await open([page(), [box('Next.', 200)]]);
    const at = await start('in', 'Two.');
    expect(await typingOutcome(NOTE_PATH, at, ['Two.', lines(12)])).toMatchObject({newPages: 1, nextMoves: false});
    const {message, showPage} = await type(at, 'Two.', lines(12));
    expect(pages()).toEqual([['One. @200', 'Two. @400', 'xxxxxxxxxxxx @478', 'Three. @1098'], ['Four. @100'], ['Next. @200']]);
    expect([message, showPage]).toEqual(['Page 1 is updated. 1 paragraph is on the new page 2.', 1]);
  });

  it('goes on over several new pages, and cuts a paragraph longer than a page', async () => {
    await open([page()]);
    const words = Array.from({length: 300}, (_, index) => `Sentence ${index}.`).join(' ');
    const {message} = await type(await start('in', 'Four.'), 'Four.', words);
    expect(state.pages.length).toBeGreaterThan(3);
    expect(message).toContain('are on the new pages 2–');
    const typed = state.pages.slice(1).flatMap(elements => elements.sort((a, b) => a.textBox.textRect.top - b.textBox.textRect.top).map(element => element.textBox.textContentFull)).join(' ');
    expect(typed).toBe(words);
    expect(state.pages.slice(1).flat().every(element => element.textBox.textRect.bottom <= 1247)).toBe(true);
  });

  it('removes an emptied paragraph and moves nothing up', async () => {
    await open([page()]);
    await type(await start('in', 'Two.'));
    expect(pages()).toEqual([['One. @200', 'Three. @480', 'Four. @900']]);
  });

  it('keeps the textbox with its paragraph when something is typed before it', async () => {
    await open([page()]);
    await type(await start('in', 'Two.'), 'Before.', 'Two.');
    expect(pages()[0]).toEqual(['One. @200', 'Before. @400', 'Two. @468', 'Three. @548', 'Four. @900']);
    expect(state.pages[0].find(element => element.userData)?.textBox.textContentFull).toBe('Two.');
  });

  it('moves textboxes side by side together, and leaves one in the margin', async () => {
    await open([[box('One.', 200), {...box('Left.', 300), textBox: {...box('Left.', 300).textBox, textRect: {left: 100, right: 500, top: 300, bottom: 360}}}, box('Right.', 310, {left: 600}), box('Margin', 320, {left: 1310})].map(element => element.textBox.textContentFull === 'Margin' ? {...element, textBox: {...element.textBox, textRect: {left: 1310, right: 1390, top: 320, bottom: 380}}} : element)]);
    await type(await start('in', 'One.'), lines(4));
    expect(pages()[0]).toEqual(['xxxxxxxxxxxx @200', 'Margin @320', 'Left. @440', 'Right. @450']);
  });
});

describe('headings', () => {
  it('get their style, and the text typed under one stands right below it', async () => {
    await open(essay());
    await type(await start('after', '## Methods'), 'First.', '### Deeper', 'Second.');
    expect(pages()[1]).toEqual(['Later on. @200', '## Methods @400', 'First. @478', '### Deeper @576', 'Second. @644', 'How it was d @814']);
    const {structure} = getSettings().import;
    expect(state.pages[1].find(element => element.textBox?.textContentFull === '### Deeper')?.textBox.fontSize).toBe(structure.heading3.fontSize);
  });

  it('go along to the new page with the text under them', async () => {
    await open([[box('One.', 200), box('## Low', 1150)], [box('Next.', 200)]]);
    const {message} = await type(await start('after', '## Low'), lines(3));
    expect(pages()).toEqual([['One. @200'], ['## Low @100', 'xxxxxxxxxxxx @178'], ['Next. @200']]);
    expect(message).toBe('Page 1 is updated. “Low” and 1 paragraph are on the new page 2.');
  });

  it('a paragraph that becomes one is written as one', async () => {
    await open([[box('One.', 200)]]);
    await type(await start('in', 'One.'), '# One');
    expect(state.pages[0].find(element => element.type === 500)?.textBox).toMatchObject({textContentFull: '# One', textBold: 1, fontSize: getSettings().import.structure.heading1.fontSize});
  });

  it('under the user\'s own NOTE title are left alone above the typed text', async () => {
    const mine = box('Mine', 200);
    await open([[mine, title(mine), box('One.', 400)]]);
    await type(await start('in', 'One.'), 'One more.');
    expect(noteNow().filter(line => line.startsWith('title'))).toEqual(['title [100,200,1300,260] style 1']);
  });
});

describe('an empty page', () => {
  it('starts at the top margin', async () => {
    await open([[box('One.', 200)], []]);
    const at = startAtEnd(await blocksNow(), 1) as TypingStart;
    expect(at).toEqual({kind: 'page', page: 1});
    await type(at, '# Open', 'A thought.');
    expect(pages()).toEqual([['One. @200'], ['# Open @100', 'A thought. @168']]);
  });
});

describe('handwriting', () => {
  const beside = () => [box('One.', 200), box('Two.', 400)];
  it.each([
    ['in the margin is no obstacle', stroke(1310, 420, 80, 300), false],
    ['above is none', stroke(300, 80, 400, 100), false],
    ['under the paragraph is one', stroke(300, 600, 400, 200), true],
    ['below the text\'s end is none', stroke(300, 1400, 400, 200), false],
    ['a dot is none', stroke(700, 900, 5, 5), false],
  ])('%s', async (_name, ink, blocked) => {
    await open([[...beside(), ink]]);
    const at = await start('in', 'Two.');
    expect(!!(await typingObstacle(NOTE_PATH, at))).toBe(blocked);
    if (blocked) {
      const before = noteNow();
      await expect(type(at, 'Two and more.')).rejects.toThrow('Handwriting');
      expect(noteNow()).toEqual(before);
    }
  });
});

describe('a linked file', () => {
  it('gets the changed paragraph and the new one after it', async () => {
    await open(linkedFile());
    await type(await start('in', 'First paragraph.'), 'First paragraph, longer.', 'And a new one.');
    await updateFiles();
    expect(state.files.get(FILE_PATH)).toContain('First paragraph, longer.\n\nAnd a new one.\n\nAdded by hand.\n\nSecond paragraph.');
  });
});

describe('when NOTE refuses a step', () => {
  it('no old text is gone', async () => {
    const note = () => [[box('One.', 200), box('Two.', 400), box('Three.', 1100)], [box('Next.', 200)]];
    for (let failAt = 1; failAt < 8; failAt++) {
      await open(note());
      const at = await start('in', 'Two.');
      state.failAt = failAt;
      await type(at, 'Two.', lines(16)).catch(() => undefined);
      const texts = state.pages.flat().map(element => element.textBox?.textContentFull);
      expect(texts).toEqual(expect.arrayContaining(['One.', 'Two.', 'Three.', 'Next.']));
    }
  });
});
