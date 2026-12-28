import {commitChange, clearChangesForTests, inOrder, onNoteChange, pendingChanges, shownPages, whenWritten, type NoteChange, type NoteEvent} from '../../src/actions/note/changeNote';
import {readNote} from '../../src/actions/note/noteReader';
import {clearNotesForTests, openNoteSession} from '../../src/actions/note/noteStore';
import {CLEANUP_KEY} from '../../src/domain/outlinePlan';
import type {NotePages} from '../../src/domain/note/edit';
import {outlineEdit, thinkingMoveOf, type Ask} from './actions';
import {essay, fullPages, longText, thinking, type ExampleNote} from './exampleNotes';
import {marksOf, markedPages, tagMarkedPages} from './markActions';
import {noteInMemory, noteNow, NOTE_PATH, setNote, state, textsNow} from './fakeNote';

jest.mock('sn-plugin-lib', () => require('./fakeNote').fakeSdk);
jest.mock('react-native-fs', () => require('./fakeNote').fakeFs);
jest.mock('../../src/utils/pause', () => ({pause: async () => undefined}));

/** Changes shown at once and written behind (technical-design-note-model.md §7.2, §13.3). */

type Step = () => Promise<NoteChange>;

const outline = (...asks: Ask[]): Step => () => made(outlineEdit(asks));
const cleanUp: Step = () => made(outlineEdit([{kind: 'cleanup', key: CLEANUP_KEY, scope: {kind: 'note'}}]));
const toThinking = (text: string, onto: number | null): Step => () => thinkingMoveOf(text, onto);
const rename = (key: string, text: string) => outline({kind: 'text', key, text});

async function made(edit: ReturnType<typeof outlineEdit>): Promise<NoteChange> {
  const result = await edit;
  if (typeof result === 'string') {
    throw new Error(result);
  }
  return result.change;
}

/** Changes made one right after the other, each on what the one before left on the screen. */
const SEQUENCES: Array<[name: string, note: () => ExampleNote, steps: Step[]]> = [
  ['three headings', essay, [rename('# The first steps', 'First steps'), rename('Results', 'What we found'), rename('# First steps', 'Steps')]],
  ['a heading, then its paragraph moved, then a level', essay, [
    rename('# The first steps', 'First steps'),
    outline({kind: 'move', key: 'It needs time.', before: 'What came out.'}),
    outline({kind: 'level', key: '# First steps', level: 2, withSubheadings: false}),
  ]],
  ['a moved text moved again', essay, [
    outline({kind: 'move', key: 'Later on.', before: 'What came out.'}),
    outline({kind: 'move', key: 'Later on.', before: '# The first steps'}),
  ]],
  ['pages that overflow, twice', fullPages, [
    outline({kind: 'move', key: 'Fourth.', before: 'First.'}),
    rename('# Short', 'A much longer heading that needs more than one line on this page, surely'),
  ]],
  ['two texts to a new thinking page, then a heading', thinking, [toThinking('Nobody knows.', null), toThinking('Everybody.', 1), rename('# The answer', 'An answer')]],
  ['onto a new page in the note, then another', thinking, [toThinking('Everybody.', 2), toThinking('Nobody knows.', 1)]],
  ['clean up after a heading', essay, [rename('# The first steps', 'First steps'), cleanUp]],
  ['clean up, then a heading', longText, [cleanUp, cleanUp]],
  ['apply on two pages, one after the other', markedPages, [
    async () => marksOf([{page: 0, texts: {'One two three four.': 'One two three four. '.repeat(9)}, strokes: [0]}]),
    async () => marksOf([{page: 1, texts: {'Another page.': 'The other page.'}, strokes: [0]}]),
  ]],
];

let close = () => undefined as void;
let events: NoteEvent[] = [];

async function start(note: () => ExampleNote, held = true): Promise<void> {
  close();
  clearChangesForTests();
  clearNotesForTests();
  const {pages, files} = note();
  setNote(pages, files);
  await tagMarkedPages().catch(() => undefined);
  close = openNoteSession();
  events = [];
  onNoteChange(event => events.push(event));
  if (held) {
    await readNote(NOTE_PATH);
  }
}

/** Texts with their tags, page by page, in no order: what the screens are built from. */
const texts = (pages: NotePages | null) =>
  [...(pages ?? [])].map(([page, elements]) => [
    page,
    ...elements.filter(element => element.type === 500).map(({textBox, userData}) => `${textBox?.textContentFull} ${JSON.stringify(textBox?.textRect)} ${userData?.replace(/"id":"[^"]*"|"[to]*":"b-[^"]*"/g, '') ?? ''}`).sort(),
  ]);

const failures = () => events.filter((event): event is NoteEvent & {kind: 'failed'} => event.kind === 'failed');

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

/** Ids and times differ from run to run. */
const plainNote = () => noteNow().map(line => line.replace(/"(id|to)":"[^"]*"/g, '"$1"').replace(/\bb-[\w-]+/g, 'id'));

describe('changes made quickly one after the other', () => {
  it.each(SEQUENCES)('%s: shown before they are written, and the same as one by one', async (_name, note, steps) => {
    await start(note);
    for (const step of steps) {
      await commitChange(await step());
      await whenWritten();
    }
    const oneByOne = plainNote();
    const changes = state.changes;

    await start(note);
    for (const step of steps) {
      const change = await step();
      const written = state.changes;
      await commitChange(change);
      const shown = texts(shownPages(NOTE_PATH));
      expect(events.at(-1)?.kind === 'shown' || state.changes === written).toBe(true);
      expect(shown.length).toBeGreaterThan(0);
    }
    const shown = texts(shownPages(NOTE_PATH));
    await whenWritten();
    expect(failures()).toEqual([]);
    expect(pendingChanges(NOTE_PATH)).toBe(0);
    expect(plainNote()).toEqual(oneByOne);
    expect(state.changes).toBe(changes);
    // Nothing on the screen moves when the last one is written.
    expect(texts(shownPages(NOTE_PATH))).toEqual(shown);
  });

  it('follows each textbox to its new number', async () => {
    await start(essay);
    await commitChange(await outline({kind: 'move', key: 'Later on.', before: 'What came out.'})());
    const [shown] = events;
    const place = [...shown.places.values()].find(item => item.numInPage < 0);
    expect(place).toBeDefined();
    await whenWritten();
    const written = events.at(-1);
    const now = written?.places.get(`${place?.page}:${place?.numInPage}`);
    expect(now?.text).toBe(place?.text);
    expect(state.pages[now?.page ?? 0].find(element => element.numInPage === now?.numInPage)?.textBox.textContentFull.trim()).toBe(place?.text);
  });
});

describe('a change NOTE refuses or ignores', () => {
  it.each(SEQUENCES)('%s: the screens show the note again, no text is lost, Try again makes the rest', async (_name, note, steps) => {
    await start(note);
    const before = textsNow();
    for (const step of steps) {
      await commitChange(await step());
    }
    await whenWritten();
    const count = state.changes;
    const wanted = plainNote();
    let retried = 0;
    for (const failure of ['refuse', 'ignore'] as const) {
      for (let failAt = 1; failAt <= count; failAt++) {
        const where = `${failure} step ${failAt} of ${count}`;
        await start(note);
        state.failAt = failAt;
        state.failure = failure;
        for (const step of steps) {
          // A step on something taken back meanwhile can't be made any more; nor does it change anything.
          await step().then(commitChange).catch(() => undefined);
        }
        await whenWritten();
        const now = [...(await readNote(NOTE_PATH)).entries()];
        expect([where, now.map(([, page]) => page)]).toEqual([where, noteInMemory()]);
        expect([where, texts(shownPages(NOTE_PATH))]).toEqual([where, texts(new Map(now))]);
        expect([where, textsNow().join('').length >= Math.min(before.join('').length, wanted.length)]).toEqual([where, true]);
        const [failed] = failures();
        // A step NOTE only pretended to do is told as a problem of a change that is written.
        const asWritten = events.every(event => event.kind !== 'written' || !event.done.problem);
        if (failed?.retry && asWritten && events.filter(event => event.kind === 'shown').length === steps.length) {
          await failed.retry();
          await whenWritten();
          expect([where, ...plainNote()]).toEqual([where, ...wanted]);
          retried += 1;
        }
      }
    }
    expect(retried).toBeGreaterThan(0);
  });

  it('takes back what waits behind it, and says so', async () => {
    await start(thinking);
    const before = noteNow();
    state.failAt = 1;
    state.failure = 'ignore';
    await commitChange(await toThinking('Nobody knows.', null)());
    await commitChange(await rename('# The answer', 'An answer')());
    await whenWritten();
    expect(noteNow()).toEqual(before);
    expect(failures()).toHaveLength(1);
    expect(failures()[0].message).toContain('1 later change was not made either.');
    expect(failures()[0].pending).toBe(0);
  });
});

describe('what else happens on the note', () => {
  it('tries once more when NOTE was busy', async () => {
    await start(essay);
    state.failAt = 1;
    state.busy = true;
    await commitChange(await rename('## Methods', 'How')());
    await whenWritten();
    expect(events.map(event => event.kind)).toEqual(['shown', 'written']);
    expect(textsNow()).toContain('## How');
  });

  it('runs after the changes before it and holds up those after it', async () => {
    await start(essay);
    const order: string[] = [];
    onNoteChange(event => event.kind === 'written' && order.push('written'));
    await commitChange(await rename('# The first steps', 'First steps')());
    const work = inOrder(async () => {
      order.push('work starts');
      await Promise.resolve();
      order.push('work ends');
    });
    await commitChange(await rename('Results', 'What we found')());
    await work;
    await whenWritten();
    expect(order).toEqual(['written', 'work starts', 'work ends', 'written']);
  });

  it('shows an Apply before the whole note was read, and reads no other page for it', async () => {
    await start(markedPages, false);
    state.calls = [];
    await commitChange(marksOf([{page: 1, texts: {'Another page.': 'The other page.'}, strokes: [0]}]));
    expect(shownPages(NOTE_PATH)).toBeNull();
    await whenWritten();
    expect(state.calls.filter(call => call === 'getElements 0')).toEqual([]);
    expect(textsNow()).toContain('The other page.');
  });

  it('leaves the note and the screens alone when a change cannot be planned', async () => {
    await start(essay);
    const change = await rename('Results', 'What we found')();
    state.pages[2].forEach(element => element.textBox && (element.textBox.textContentFull = 'Else'));
    close();
    close = openNoteSession();
    await expect(commitChange(change)).rejects.toThrow('changed since');
    expect(events).toEqual([]);
    expect(pendingChanges(NOTE_PATH)).toBe(0);
  });
});
