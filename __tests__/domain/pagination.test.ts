import {paginateTextboxBlocksIntoPages} from '../../src/domain/blockPagination';
import type {MeasureTextboxHeight} from '../../src/domain/paginationCore';

/** A fake measurement: one pixel per character, so a 100 px page holds 100 characters. */
const measureByLength: MeasureTextboxHeight = async text => text.length;
const PAGE = {left: 100, top: 200, right: 700, bottom: 300};

describe('pagination with a passed-in measurement', () => {
  it('passes width, font and the blank-line flag to the measurement', async () => {
    const calls: unknown[][] = [];
    const recordingMeasure: MeasureTextboxHeight = async (...args) => {
      calls.push(args);
      return 10;
    };
    await paginateTextboxBlocksIntoPages({
      blocks: [{role: 'paragraph', text: 'short', fontSize: 40, bold: false}],
      maxRect: PAGE,
      fontPath: '/fonts/x.ttf',
      addExplicitEmptyLineHeight: false,
      measureHeight: recordingMeasure,
    });
    expect(calls[0]).toEqual(['short', 600, 40, '/fonts/x.ttf', false]);
  });

  it('stacks blocks with a gap and moves a block that no longer fits to the next page', async () => {
    const pages = await paginateTextboxBlocksIntoPages({
      blocks: [
        {role: 'heading1', text: 'h'.repeat(50), fontSize: 60, bold: true},
        {role: 'paragraph', text: 'p'.repeat(60), fontSize: 36, bold: false},
      ],
      maxRect: PAGE,
      measureHeight: measureByLength,
    });
    expect(pages.length).toBe(2);
    expect(pages[0].chunks[0]).toMatchObject({fontSize: 60, bold: true, rect: {top: 200, bottom: 250}});
    expect(pages[1].chunks[0]).toMatchObject({fontSize: 36, bold: false, rect: {top: 200, bottom: 260}});
  });

  it('starts a new page before a block that breaks, unless it is first on its page', async () => {
    const pages = await paginateTextboxBlocksIntoPages({
      blocks: [
        {role: 'heading1', text: 'a', fontSize: 60, bold: true, divider: true},
        {role: 'paragraph', text: 'p', fontSize: 36, bold: false},
        {role: 'heading1', text: 'b', fontSize: 60, bold: true, divider: true},
        {role: 'heading2', text: 'h', fontSize: 46, bold: true},
      ],
      maxRect: {left: 100, top: 0, right: 700, bottom: 2000},
      breakBefore: block => !!block.divider,
      measureHeight: measureByLength,
    });
    expect(pages.map(page => page.chunks.map(chunk => chunk.text))).toEqual([['a', 'p'], ['b', 'h']]);
  });

  it('puts the heading gap above a heading and keeps a heading with its paragraph', async () => {
    const pages = await paginateTextboxBlocksIntoPages({
      blocks: [
        {role: 'paragraph', text: 'p'.repeat(30), fontSize: 36, bold: false},
        {role: 'heading2', text: 'h'.repeat(10), fontSize: 46, bold: true},
        {role: 'paragraph', text: 'q'.repeat(20), fontSize: 36, bold: false},
        {role: 'heading2', text: 'i'.repeat(10), fontSize: 46, bold: true},
        {role: 'paragraph', text: 'r'.repeat(40), fontSize: 36, bold: false},
      ],
      maxRect: PAGE,
      blockGap: 5,
      headingGap: 15,
      minHeight: 1,
      measureHeight: measureByLength,
    });
    // Page 1: p 200–230, h 245–255, q 260–280; i would end at 305 > 300: i and r move on.
    expect(pages[0].chunks.map(chunk => [chunk.text[0], chunk.rect.top])).toEqual([
      ['p', 200],
      ['h', 245],
      ['q', 260],
    ]);
    expect(pages[1].chunks.map(chunk => [chunk.text[0], chunk.rect.top])).toEqual([
      ['i', 200],
      ['r', 215],
    ]);
  });

  it('moves a heading that fits but whose paragraph doesn\'t', async () => {
    const pages = await paginateTextboxBlocksIntoPages({
      blocks: [
        {role: 'paragraph', text: 'p'.repeat(60), fontSize: 36, bold: false},
        {role: 'heading1', text: 'h'.repeat(10), fontSize: 52, bold: true},
        {role: 'paragraph', text: 'q'.repeat(40), fontSize: 36, bold: false},
      ],
      maxRect: PAGE,
      blockGap: 5,
      headingGap: 10,
      minHeight: 1,
      measureHeight: measureByLength,
    });
    // The heading would fit (270–280), its paragraph not (285–325): both start page 2.
    expect(pages.map(page => page.chunks.map(chunk => chunk.text[0]))).toEqual([['p'], ['h', 'q']]);
  });
});
