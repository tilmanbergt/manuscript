import {formatBlockTag, newBlockId, parseBlockTag, pieceTag, withHeadingMark} from '../../src/domain/blockTag';
import type {ScannedTextBox} from '../../src/domain/exportClassification';
import {combinePages, readPages, unreadPages, type PageReview} from '../../src/domain/manuscriptPages';
import {createEmptyPreview} from '../../src/domain/markerText';
import type {EditMarkerPreview, ReviewChange} from '../../src/domain/markerTypes';
import {
  buildOutline,
  matchesFilter,
  firstLineOf,
  lastLineOf,
  parseBlockStatuses,
  serializeBlockStatuses,
} from '../../src/domain/outlineModel';

const change = (id: string, num: number, target = 'tb'): ReviewChange => ({
  id,
  kind: target.startsWith('new:') ? 'newParagraph' : 'delete',
  uuid: target,
  numInPage: num,
  lineIndex: 0,
  range: {kind: 'delete', start: 0, end: 0},
  strokes: [1],
  textStart: 0,
});

const preview = (ops: ReviewChange[], extra: Partial<EditMarkerPreview> = {}): EditMarkerPreview => ({
  ...createEmptyPreview(),
  changes: ops,
  ...extra,
});

describe('manuscript pages', () => {
  const plan = (page: number) => ({notePath: '/n', page, changes: [change(`p${page}`, 3)], recognizedMarkerNums: [1], textMutations: [], penEditIds: [], insertions: []});
  const pages: Record<number, PageReview> = {
    2: {state: 'read', preview: preview([change('b', 4)], {canApply: true, applyPlan: plan(2), pendingCount: 1})},
    0: {state: 'read', preview: preview([change('a', 3)], {canApply: true, applyPlan: plan(0)})},
    1: {state: 'reading'},
    3: {state: 'failed', message: 'x'},
  };

  it('lists every read page\'s changes in page order and gathers the plans', () => {
    const view = combinePages(pages);
    expect(view.entries.map(entry => entry.key)).toEqual(['0:a', '2:b']);
    expect(view.plans.map(item => item.page)).toEqual([0, 2]);
    expect(view.readyCount).toBe(2);
    expect(view.pendingCount).toBe(1);
  });

  it('knows what is left to read', () => {
    expect(unreadPages(5, pages)).toEqual([3, 4]);
    expect(readPages(pages)).toEqual([0, 2]);
  });
});

describe('block tag', () => {
  it('round-trips and ignores anything else', () => {
    const userData = formatBlockTag({v: 1, id: 'b-abc', s: 's-1', i: 4, p: 0});
    expect(parseBlockTag(userData)).toEqual({v: 1, id: 'b-abc', s: 's-1', i: 4, p: 0});
    expect(parseBlockTag('tbt:b:{"v":1}')).toBeNull();
    expect(parseBlockTag('tbt:b:{broken')).toBeNull();
    expect(parseBlockTag('gtdpara:mark:1')).toBeNull();
    expect(parseBlockTag(null)).toBeNull();
    expect(newBlockId(new Date(0), () => 0)).toBe('b-00000');
    expect(parseBlockTag(formatBlockTag({v: 1, id: 'b-m', d: 1}))).toEqual({v: 1, id: 'b-m', d: 1});
    expect(parseBlockTag('tbt:b:{"v":1,"id":"b-m","d":2}')).toEqual({v: 1, id: 'b-m'});
  });

  it('sets and clears the default-heading mark, tagging an untagged textbox only to mark it', () => {
    const now = new Date(0);
    const tagged = formatBlockTag({v: 1, id: 'b-1', s: 's1', i: 2});
    expect(parseBlockTag(withHeadingMark(tagged, true, now))).toEqual({v: 1, id: 'b-1', s: 's1', i: 2, d: 1});
    expect(parseBlockTag(withHeadingMark(withHeadingMark(tagged, true, now), false, now))).toEqual(parseBlockTag(tagged));
    expect(parseBlockTag(withHeadingMark(null, true, now))).toMatchObject({v: 1, d: 1});
    expect(withHeadingMark(null, false, now)).toBeNull();
    expect(withHeadingMark('another plugin', false, now)).toBe('another plugin');
  });

  it('gives a cut block\'s first piece its tag and the others their own, without the mark', () => {
    const now = new Date(0);
    const linked = formatBlockTag({v: 1, id: 'b-1', s: 's1', i: 2, p: 0, d: 1});
    expect(parseBlockTag(pieceTag(linked, 0, now))).toEqual({v: 1, id: 'b-1', s: 's1', i: 2, d: 1});
    expect(parseBlockTag(pieceTag(linked, 1, now))).toMatchObject({s: 's1', i: 2, p: 1});
    expect(parseBlockTag(pieceTag(linked, 1, now))).not.toHaveProperty('d');
    const own = formatBlockTag({v: 1, id: 'b-2', d: 1});
    expect([pieceTag(own, 0, now), pieceTag(own, 1, now)]).toEqual([own, null]);
  });
});

describe('outline', () => {
  const item = (page: number, numInPage: number, text: string, extra: Partial<ScannedTextBox> = {}): ScannedTextBox => ({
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
    rect: null,
    ...extra,
  });
  const long = 'Capture what matters first, then let the rest settle. A list made in the evening looks different in the morning. The next morning decides what was worth keeping.';

  it('shows first and last line of a long block, the first only of a short one', () => {
    expect(firstLineOf('Short text')).toBe('Short text');
    expect(lastLineOf('Short text')).toBe('');
    expect(firstLineOf(long)).toBe('Capture what matters first, then let the rest settle. A list …');
    expect(lastLineOf(long)).toBe('… the morning. The next morning decides what was worth keeping.');
  });

  it('builds blocks with status by tag and edits pending from read pages', () => {
    const tag = formatBlockTag({v: 1, id: 'b-1'});
    const blocks = buildOutline(
      [item(0, 3, 'Rest', {role: 'heading', userData: tag}), item(0, 5, long), item(1, 2, 'Other page')],
      {'b-1': 'final'},
      {0: {state: 'read', preview: preview([change('x', 5), change('y', 5), change('z', 0, 'new:pe')])}},
    );
    expect(blocks.map(block => [block.key, block.kind, block.status, block.pendingEdits])).toEqual([
      ['b-1', 'paragraph', 'final', 0],
      ['0:5', 'paragraph', 'open', 2],
      ['1:2', 'paragraph', 'open', null],
    ]);
    expect(blocks.map(block => [matchesFilter(block, 'edits'), matchesFilter(block, 'notFinal')])).toEqual([
      [false, false],
      [true, true],
      [false, true],
    ]);
  });

  it('gives a textbox and its copies in NOTE keys of their own (#125)', () => {
    const tag = formatBlockTag({v: 1, id: 'b-1'});
    const blocks = buildOutline([item(0, 3, 'One', {userData: tag}), item(0, 5, 'One', {userData: tag}), item(1, 5, 'One', {userData: tag})], {}, {});
    expect(blocks.map(block => block.key)).toEqual(['b-1', '0:5', '1:5']);
  });

  it('takes a heading\'s level from its #s, its file\'s record or its NOTE title, never its look', () => {
    const divider = formatBlockTag({v: 1, id: 'b-f', s: 's1', k: 'f'});
    const linked = formatBlockTag({v: 1, id: 'b-h', s: 's1', i: 3});
    const blocks = buildOutline(
      [
        item(0, 0, 'Essay', {userData: divider, underTitle: true}),
        item(0, 1, '## Methods', {role: 'paragraph'}),
        item(0, 2, 'Big and bold', {role: 'heading'}),
        item(0, 3, 'Old heading', {userData: linked}),
        item(0, 4, 'Under a title', {underTitle: true}),
        item(0, 5, '#tag is not a heading'),
        item(0, 6, 'Set aside', {userData: formatBlockTag({v: 1, id: 'b-a', a: 1})}),
      ],
      {},
      {},
      {defaultLevel: 2, recordLevel: tag => (tag.i === 3 ? 5 : null)},
    );
    expect(blocks.map(block => [block.kind, block.level])).toEqual([
      ['file', 0],
      ['heading', 2],
      ['paragraph', null],
      ['heading', 3],
      ['heading', 2],
      ['paragraph', null],
      ['paragraph', null],
    ]);
    expect(blocks[6].aside).toBe(true);
  });

  it('stores statuses without the default and drops what it can\'t read', () => {
    const json = serializeBlockStatuses({'b-1': 'final', 'b-2': 'open', 'b-3': 'review'});
    expect(parseBlockStatuses(json)).toEqual({'b-1': 'final', 'b-3': 'review'});
    expect(parseBlockStatuses('{"statuses":{"b-1":"done"}}')).toEqual({});
    expect(parseBlockStatuses('nope')).toEqual({});
  });
});
