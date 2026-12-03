// A recognized text is never forgotten by the plugin (technical-design-review-speed.md §6):
// Recognize again keeps the earlier text until a new one arrives, and tagging the same handwriting
// again takes over a dropped or lost text.
import {
  askRecognizeAgain,
  inheritedText,
  storeTagReading,
  WAITING_RECOGNITION,
  type PenEditEntry,
  type PenEditIndex,
} from '../../src/domain/penEditModel';

const NOTE = '/n.note';
const box = (left: number, top: number) => ({left, top, right: left + 100, bottom: top + 40});
const entry = (id: string, overrides: Partial<PenEditEntry> = {}): PenEditEntry => ({
  id,
  kind: 'replacement',
  notePath: NOTE,
  page: 1,
  number: 1,
  createdAt: '2026-12-01T10:00:00.000Z',
  rect: box(100, 100),
  strokeRects: [box(100, 100), box(150, 100)],
  iconRect: box(60, 100),
  strokesTagged: true,
  mark: null,
  hasPicture: true,
  recognition: {status: 'done', text: 'old words', error: null, ms: 10},
  correctedText: 'fixed words',
  state: 'active',
  doneAt: null,
  awaitingMark: null,
  edges: null,
  ...overrides,
});
const index = (...entries: PenEditEntry[]): PenEditIndex => ({version: 1, entries});
const byId = (current: PenEditIndex, id: string) => current.entries.find(item => item.id === id)!;

describe('Recognize again', () => {
  const asked = askRecognizeAgain(index(entry('a'), entry('a-c1', {copyOf: 'a', correctedText: 'copy fix'})), 'a');

  it('waits for a new reading but keeps the text and every correction', () => {
    expect(byId(asked, 'a')).toEqual(
      expect.objectContaining({recognition: expect.objectContaining({status: 'waiting', text: 'old words'}), correctedText: 'fixed words', clearCorrection: true}),
    );
    expect(byId(asked, 'a-c1')).toEqual(expect.objectContaining({correctedText: 'copy fix'}));
    expect(byId(asked, 'a-c1').clearCorrection).toBeUndefined();
  });

  it('a new text replaces the earlier one everywhere and clears the correction where it was asked', () => {
    const {index: after, keptEarlier} = storeTagReading(asked, 'a', {status: 'done', text: 'new words', error: null, ms: 5});
    expect(keptEarlier).toBe(false);
    expect(byId(after, 'a')).toEqual(expect.objectContaining({recognition: expect.objectContaining({text: 'new words'}), correctedText: null}));
    expect(byId(after, 'a').clearCorrection).toBeUndefined();
    expect(byId(after, 'a-c1')).toEqual(expect.objectContaining({recognition: expect.objectContaining({text: 'new words'}), correctedText: 'copy fix'}));
  });

  it.each(['failed', 'empty'] as const)('a %s reading keeps the earlier text and the correction', status => {
    const {index: after, keptEarlier} = storeTagReading(asked, 'a', {status, text: '', error: status === 'failed' ? 'x' : null, ms: 5});
    expect(keptEarlier).toBe(true);
    expect(byId(after, 'a')).toEqual(expect.objectContaining({recognition: expect.objectContaining({status: 'done', text: 'old words'}), correctedText: 'fixed words'}));
  });

  it('a first reading that fails is stored as failed', () => {
    const first = index(entry('b', {recognition: WAITING_RECOGNITION, correctedText: null}));
    const {index: after, keptEarlier} = storeTagReading(first, 'b', {status: 'failed', text: '', error: 'x', ms: 5});
    expect(keptEarlier).toBe(false);
    expect(byId(after, 'b').recognition.status).toBe('failed');
  });
});

describe('tagging the same handwriting again', () => {
  const at = {notePath: NOTE, page: 1, rect: box(100, 100)};

  it('takes over a dropped text with its correction', () => {
    const earlier = index(entry('a', {state: 'dropped', dropReason: 'user'}));
    expect(inheritedText(earlier, ['a', 'a'], at)).toEqual({
      recognition: expect.objectContaining({status: 'done', text: 'old words'}),
      correctedText: 'fixed words',
    });
  });

  it('a lost copy: the original text, the copy correction', () => {
    const earlier = index(entry('a', {state: 'applied'}), entry('a-c1', {copyOf: 'a', state: 'lost', correctedText: 'copy fix'}));
    expect(inheritedText(earlier, ['a', 'a'], at)?.correctedText).toBe('copy fix');
  });

  it('nothing when strokes are mixed, untagged, counted differently, or the earlier text is active or applied', () => {
    const dropped = index(entry('a', {state: 'dropped'}));
    expect(inheritedText(dropped, ['a', null], at)).toBeNull();
    expect(inheritedText(dropped, ['a', 'b'], at)).toBeNull();
    expect(inheritedText(dropped, ['a', 'a', 'a'], at)).toBeNull();
    expect(inheritedText(index(entry('a')), ['a', 'a'], at)).toBeNull();
    expect(inheritedText(index(entry('a', {state: 'applied'})), ['a', 'a'], at)).toBeNull();
    expect(inheritedText(dropped, [], at)).toBeNull();
  });
});
