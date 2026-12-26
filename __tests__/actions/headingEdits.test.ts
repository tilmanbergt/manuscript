import type {Element} from 'sn-plugin-lib';
import {formatBlockTag, parseBlockTag} from '../../src/domain/blockTag';
import type {ScannedTextBox} from '../../src/domain/exportClassification';
import {buildOutline} from '../../src/domain/outlineModel';
import {CLEANUP_KEY, plannedOrder, type PlannedChange} from '../../src/domain/outlinePlan';
import {ELEMENT_TYPE_STROKE, TEXT_TYPE_NORMAL} from '../../src/domain/textboxModel';
import type {PageRewrite, RewriteEdits, TextElement} from '../../src/actions/pageRewrite';

/** Headings keep their #s (#108): what an Outline change and Clean up write. */

jest.mock('sn-plugin-lib', () => ({PluginCommAPI: {}, PluginFileAPI: {}, PluginNoteAPI: {}, PluginManager: {}}));
jest.mock('react-native-fs', () => ({}));
const mockPages = new Map<number, unknown[]>();
jest.mock('../../src/supernote/noteElements', () => ({
  readPageElements: async (_note: string, page: number) => mockPages.get(page) ?? [],
  readPageSizeForDiagnostics: async () => ({width: 1404, height: 1872}),
}));
/** A line is 60 px high and holds 40 characters. */
const mockHeight = async (text: string) => Math.ceil(text.length / 40) * 60;
jest.mock('../../src/supernote/textboxMetrics', () => ({
  estimateTextboxHeight: (text: string) => mockHeight(text),
  measureTextboxHeight: (text: string) => mockHeight(text),
}));
let mockRewrite: PageRewrite | null = null;
jest.mock('../../src/actions/pageRewrite', () => ({
  rewritePages: async (_note: string, _count: number, rewrite: PageRewrite) => {
    mockRewrite = rewrite;
    return {backupPath: null, takenOver: 0, titlesNote: ''};
  },
}));

import {applyCleanup, checkCleanup} from '../../src/actions/cleanupApply';
import {applyOutlinePlan, checkRebuild} from '../../src/actions/outlineApply';

const mark = (id: string) => formatBlockTag({v: 1, id, d: 1});

function item(page: number, numInPage: number, text: string, userData: string | null, height = 60): ScannedTextBox {
  const top = 200 + numInPage * 200;
  return {
    page,
    numInPage,
    userData,
    text,
    rect: {left: 100, right: 1300, top, bottom: top + height},
    role: 'paragraph',
    styleSignature: '',
    fontSize: 36,
    bold: false,
    italic: false,
    border: false,
  };
}
const elementOf = (box: ScannedTextBox) =>
  ({
    type: TEXT_TYPE_NORMAL,
    layerNum: 0,
    numInPage: box.numInPage,
    uuid: `${box.page}:${box.numInPage}`,
    userData: box.userData,
    textBox: {textContentFull: box.text, textRect: box.rect, fontSize: box.fontSize},
  } as unknown as Element);
const stroke = {type: ELEMENT_TYPE_STROKE, layerNum: 0, numInPage: 9, uuid: 's'};
const review = {unread: [], pendingByPage: new Map<number, number>()};

function outline(items: ScannedTextBox[], plan: PlannedChange[]) {
  mockPages.clear();
  items.forEach(box => mockPages.set(box.page, [...(mockPages.get(box.page) ?? []), elementOf(box)]));
  const blocks = buildOutline(items, {}, {}, {defaultLevel: 2});
  return {blocks, planned: plannedOrder(blocks, plan)};
}

/** What the rewrite writes: text and tag of every textbox changed or written new. */
function written(items: ScannedTextBox[]): Array<[string, string | null]> {
  const found = new Map(
    (mockRewrite as PageRewrite).blocks.map(block => [
      block.key,
      elementOf(items.find(box => box.page === block.page && box.numInPage === block.numInPage) as ScannedTextBox) as TextElement,
    ]),
  );
  const edits: RewriteEdits = (mockRewrite as PageRewrite).edits(found, {now: new Date(0), at: page => page});
  return [
    ...[...edits.modify.values()].flat().map((element): [string, string | null] => [
      element.textBox?.textContentFull ?? '',
      (element.userData as unknown as string) ?? null,
    ]),
    ...[...edits.inserts.values()].flat().map((insert): [string, string | null] => [insert.text, insert.userData ?? null]),
  ];
}

describe('an Outline change', () => {
  const level = (key: string, to: 0 | 1 | 2 | 3): PlannedChange => ({kind: 'level', key, level: to, withSubheadings: false});

  it('gives a new heading of the default level its #s, and no mark', async () => {
    const items = [item(0, 1, 'Methods', null)];
    const {blocks, planned} = outline(items, [level('0:1', 2)]);
    const check = await checkRebuild('/n', 1, blocks, planned, review);
    const {message} = await applyOutlinePlan('/n', 1, blocks, planned, check, () => undefined);
    expect(message).toBe('1 heading level changed on 1 page.');
    expect(written(items)).toEqual([['## Methods', null]]);
  });

  it('gives headings without #s on the pages it writes theirs; the mark goes, the id stays; not counted', async () => {
    const items = [item(0, 1, 'Methods', null), item(0, 2, 'Results', mark('b-r')), item(1, 1, 'Later', mark('b-l'))];
    const {blocks, planned} = outline(items, [level('0:1', 1)]);
    const check = await checkRebuild('/n', 2, blocks, planned, review);
    const {message} = await applyOutlinePlan('/n', 2, blocks, planned, check, () => undefined);
    expect(message).toBe('1 heading level changed on 1 page.');
    expect(written(items).map(([text, tag]) => [text, parseBlockTag(tag)])).toEqual([
      ['# Methods', null],
      ['## Results', {v: 1, id: 'b-r'}],
    ]);
  });

  it("leaves a heading that would grow alone on a page that isn't laid out again", async () => {
    // 39 characters: with "## " it needs a second line, and the page's handwriting would be in the way.
    const items = [item(0, 1, 'Methods', null), item(0, 2, 'x'.repeat(39), mark('b-r'))];
    const {blocks, planned} = outline(items, [level('0:1', 1)]);
    mockPages.set(0, [...(mockPages.get(0) ?? []), stroke]);
    const check = await checkRebuild('/n', 1, blocks, planned, review);
    expect(check.blockers).toEqual([]);
    expect([...check.headings.keys()]).toEqual(['0:1']);
  });

  it('lays the page out with a heading that grows by its #s when the page is laid out anyway', async () => {
    const items = [item(0, 1, 'y'.repeat(39), null), item(0, 2, 'x'.repeat(39), mark('b-r')), item(0, 3, 'Text', null)];
    const {blocks, planned} = outline(items, [level('0:1', 1)]);
    const check = await checkRebuild('/n', 1, blocks, planned, review);
    const rect = (key: string) => check.layout?.placements.get(key)?.rect;
    // Both headings take two lines; the gaps are the page's, 120 px at most.
    expect(rect('b-r')).toMatchObject({top: (rect('0:1')?.bottom ?? 0) + 120, bottom: (rect('0:1')?.bottom ?? 0) + 240});
    expect(rect('0:3')?.top).toBe((rect('b-r')?.bottom ?? 0) + 120);
  });
});

describe("a heading's new text", () => {
  it('keeps the level and goes with a new one in one apply; its title is written anew', async () => {
    const items = [item(0, 1, '## Methods', null), item(0, 2, '# Results', null)];
    const {blocks, planned} = outline(items, [
      {kind: 'text', key: '0:1', text: 'How we did it'},
      {kind: 'text', key: '0:2', text: 'What we found'},
      {kind: 'level', key: '0:2', level: 2, withSubheadings: false},
    ]);
    const check = await checkRebuild('/n', 1, blocks, planned, review);
    const {message} = await applyOutlinePlan('/n', 1, blocks, planned, check, () => undefined);
    expect(message).toBe('2 headings renamed, 1 heading level changed on 1 page.');
    expect(written(items).map(([text]) => text)).toEqual(['## How we did it', '## What we found']);
    expect(mockRewrite?.retitle).toEqual(['0:1', '0:2']);
  });

  it('lays the page out when the textbox grows, and ignores a paragraph', async () => {
    const items = [item(0, 1, '# Methods', null), item(0, 2, 'Text', null)];
    const {blocks, planned} = outline(items, [
      {kind: 'text', key: '0:1', text: 'x'.repeat(60)},
      {kind: 'text', key: '0:2', text: 'Other'},
    ]);
    expect([...planned.texts.keys()]).toEqual(['0:1']);
    const check = await checkRebuild('/n', 1, blocks, planned, review);
    const rect = (key: string) => check.layout?.placements.get(key)?.rect ?? {top: 0, bottom: 0};
    expect(rect('0:2').top).toBe(rect('0:1').bottom + 120);
    expect(rect('0:1').bottom - rect('0:1').top).toBe(120);
  });
});

describe('Clean up layout', () => {
  it('writes headings without #s with them, measured with them, and drops the mark', async () => {
    const items = [item(0, 1, 'x'.repeat(39), mark('b-r')), item(0, 2, 'Text', null)];
    const {blocks, planned} = outline(items, [{kind: 'cleanup', key: CLEANUP_KEY, scope: {kind: 'note'}}]);
    const check = await checkCleanup('/n', 1, blocks, planned, review);
    const place = check.placements.get('b-r#0');
    expect((place?.rect.bottom ?? 0) - (place?.rect.top ?? 0)).toBeGreaterThanOrEqual(120);
    await applyCleanup('/n', 1, blocks, check, () => undefined);
    expect(written(items).map(([text, tag]) => [text, parseBlockTag(tag)])).toEqual([
      [`## ${'x'.repeat(39)}`, {v: 1, id: 'b-r'}],
      ['Text', null],
    ]);
  });
});
