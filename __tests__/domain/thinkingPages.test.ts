import {formatBlockTag, linkTag, parseBlockTag, thinkingTitleTag, type BlockTag} from '../../src/domain/blockTag';
import type {ScannedLink, ScannedTextBox} from '../../src/domain/exportClassification';
import {textPartOf} from '../../src/domain/exportClassification';
import {buildContents} from '../../src/domain/outlineContents';
import {buildOutline} from '../../src/domain/outlineModel';
import {plannedOrder} from '../../src/domain/outlinePlan';
import {ELEMENT_TYPE_LINK, ELEMENT_TYPE_STROKE, ELEMENT_TYPE_TITLE, TEXT_TYPE_NORMAL, type PageElementData} from '../../src/domain/textboxModel';
import {belowLinks, freeSlot, linkSlots, linkText, placeOnPage, planLinks, sectionTitle} from '../../src/domain/thinkingLinks';
import {homeOf, moveQuestion, nextThinkingNumber, thinkingPages, thinkingSigns} from '../../src/domain/thinkingPages';

const NOW = new Date('2026-12-26T10:00:00Z');
const AREA = {left: 100, top: 100, right: 1100, bottom: 1200};
const rect = (top: number, height = 60) => ({left: 100, top, right: 1100, bottom: top + height});

const item = (page: number, numInPage: number, text: string, tag: BlockTag | null = null): ScannedTextBox =>
  ({page, numInPage, text, rect: rect(100 * numInPage), userData: tag ? formatBlockTag(tag) : null}) as ScannedTextBox;
const link = (page: number, to: string, destPage: number, text: string): ScannedLink => ({page, numInPage: 90, to, rect: rect(170, 40), destPage, text});
const title = (id: string, t: number): BlockTag => ({v: 1, id, k: 'a', t});

const ITEMS = [
  item(0, 1, '# The first steps', {v: 1, id: 'h'}),
  item(0, 2, 'A will grows.', {v: 1, id: 'p'}),
  item(1, 1, 'Alone on its page.'),
  item(2, 1, 'T1 · The first steps', title('t1', 1)),
  item(2, 2, 'What is responsibility?'),
  item(4, 1, 'T3 · Scraps', title('t3', 3)),
  item(5, 1, 'Set aside', {v: 1, id: 'a', k: 'a'}),
];
const LINKS = [link(2, 'h', 0, 'The first steps · p. 1'), link(3, 'gone', 7, 'Old one · p. 8'), link(4, 'h', 0, 'The first steps · p. 1'), link(4, 'p', 0, 'A will grows. · p. 1')];
const blocks = (statuses = {}) => buildOutline(ITEMS, statuses, {});

describe('block tags', () => {
  it('keep a page\'s number and a link\'s target', () => {
    expect(parseBlockTag(formatBlockTag(thinkingTitleTag(4, NOW)))).toMatchObject({k: 'a', t: 4});
    expect(parseBlockTag(formatBlockTag(linkTag('h', NOW)))).toMatchObject({k: 'l', to: 'h'});
  });
});

describe('thinking pages from the outline', () => {
  it('are the numbered parts after the text, with their pages and sections', () => {
    const pages = thinkingPages(blocks(), LINKS, 6);
    expect(pages.map(({name, page, lastPage, sections}) => [name, page, lastPage, sections.map(section => [section.title, section.page])])).toEqual([
      ['T1 · The first steps', 2, 3, [['The first steps', 0], ['Old one', null]]],
      ['T3 · Scraps', 4, 4, [['The first steps', 0], ['A will grows.', 0]]],
    ]);
    expect(nextThinkingNumber(blocks())).toBe(4);
    expect(nextThinkingNumber([])).toBe(1);
  });

  it('are in no export and one entry each in the contents', () => {
    expect(textPartOf(ITEMS)).toHaveLength(3);
    const contents = JSON.stringify(buildContents(blocks()));
    expect(contents).toContain('T1 · The first steps');
    expect(contents).toContain('T3 · Scraps');
  });

  it('list archived ones last, without a sign', () => {
    const pages = thinkingPages(blocks({t1: 'final'}), LINKS, 6);
    expect(pages.map(page => [page.number, page.archived])).toEqual([[3, false], [1, true]]);
    expect([...thinkingSigns(pages, blocks(), 0)]).toEqual([[1, ['T3']], [2, ['T3']]]);
  });

  it('show one sign, and how many more', () => {
    expect(thinkingSigns(thinkingPages(blocks(), LINKS, 6), blocks(), 0)).toEqual(new Map([[1, ['T1', '+1']], [2, ['T3']]]));
  });

  it('link a text to its heading, else to the paragraph itself or the one above', () => {
    const [heading, will, alone] = blocks();
    expect(homeOf(blocks(), will, true)?.key).toBe(heading.key);
    expect(homeOf(blocks(), alone, false)?.key).toBe(heading.key);
    const plain = buildOutline([item(0, 1, 'One'), item(0, 2, 'Two')], {}, {});
    expect(homeOf(plain, plain[1], false)?.text).toBe('Two');
    expect(homeOf(plain, plain[1], true)?.text).toBe('One');
    expect(homeOf(plain, plain[0], true)).toBeNull();
  });

  it('get a new title without losing their number', () => {
    const key = blocks()[3].key;
    const planned = plannedOrder(blocks(), [{kind: 'text', key, text: 'Will and duty'}]);
    expect(planned.order[3].text).toBe('T1 · Will and duty');
    expect(plannedOrder(blocks(), [{kind: 'text', key, text: 'The first steps'}]).texts.size).toBe(0);
  });
});

describe('links on the page', () => {
  it('say title and page, cut at a word', () => {
    expect(linkText('## Developing a will of its own in the first years', 11)).toBe('Developing a will of its … · p. 12');
    expect(sectionTitle('  # Short ')).toBe('Short');
  });

  it('go into the first free of eight places', () => {
    const slots = linkSlots(AREA, 160);
    expect(slots).toHaveLength(8);
    expect(slots[7].bottom).toBeLessThan(belowLinks(160));
    expect(freeSlot(slots, [])).toEqual(slots[0]);
    expect(freeSlot(slots, [slots[0], {left: 700, top: 180, right: 710, bottom: 190}])).toEqual(slots[2]);
    expect(freeSlot(slots, slots)).toBeNull();
  });

  it('are written anew only when the page or the title changed', () => {
    const targets = new Map([['h', {text: '# The first steps', page: 0}]]);
    expect(planLinks(LINKS, targets)).toEqual([]);
    expect(planLinks([LINKS[0]], new Map([['h', {text: '# The first steps', page: 3}]]))).toMatchObject([{text: 'The first steps · p. 4', target: {page: 3}}]);
    expect(planLinks([LINKS[0]], new Map([['h', {text: '# Steps', page: 0}]]))).toMatchObject([{text: 'Steps · p. 1'}]);
  });
});

describe('the place of a text', () => {
  const element = (type: number, rest: Partial<PageElementData>): PageElementData =>
    ({uuid: 'u', type, layerNum: 0, numInPage: 1, textBox: null, title: null, link: null, picture: null, geometry: null, ...rest});
  const frame = (top: number) => ({X: 100, Y: top, width: 400, height: 40});
  const textbox = element(TEXT_TYPE_NORMAL, {textBox: {textRect: rect(300), textContentFull: 'Text'} as PageElementData['textBox']});
  const ownLink = element(ELEMENT_TYPE_LINK, {link: frame(400), userData: formatBlockTag(linkTag('h', NOW))});

  it('is below the lowest textbox, link or title', () => {
    expect(placeOnPage([textbox], 100, AREA, 18)).toEqual({top: 378});
    expect(placeOnPage([textbox, ownLink, element(ELEMENT_TYPE_TITLE, {title: frame(300)})], 100, AREA, 18)).toEqual({top: 458});
    expect(placeOnPage([textbox], 100, AREA, 18, 600)).toEqual({top: 600});
    expect(placeOnPage([], 100, AREA, 18)).toEqual({top: 100});
  });

  it('is a new page when the page is full or holds anything else', () => {
    expect(placeOnPage([textbox], 900, AREA, 18)).toEqual({newPage: 'full'});
    expect(placeOnPage([textbox, element(ELEMENT_TYPE_STROKE, {})], 100, AREA, 18)).toEqual({newPage: 'content'});
    // A link of someone else is none of ours to judge.
    expect(placeOnPage([element(ELEMENT_TYPE_LINK, {link: frame(400)})], 100, AREA, 18)).toEqual({newPage: 'content'});
  });
});

describe('the question', () => {
  const target = {name: 'T1 · The first steps', lastPage: 23};
  it('says where the text goes and what goes from its page', () => {
    expect(moveQuestion({kind: 'comment', from: 3, target: null, place: null, notes: 0})).toBe(
      'This text becomes a textbox on a new page at the end of the note. The handwriting of the comment and its sign go from page 4.',
    );
    expect(moveQuestion({kind: 'comment', from: 3, target, place: {newPage: 'content'}, notes: 0})).toContain(
      'on T1 · The first steps, on a new page after page 24, because that page has handwriting or pictures.',
    );
    expect(moveQuestion({kind: 'paragraph', from: 3, target, place: {top: 5}, notes: 2})).toBe(
      'This paragraph goes from page 4: it will be on T1 · The first steps, below the text there. The gap stays until Clean up layout. Its 2 comments and images stay on page 4.',
    );
  });
});
