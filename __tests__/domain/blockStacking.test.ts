import {keepWithNextHeight, placeNext, stackBoxes, stackStart} from '../../src/domain/blockStacking';

const frame = {top: 100, bottom: 1000};

describe('placeNext', () => {
  it('puts the first block of a page at its top, without a gap', () => {
    expect(placeNext(stackStart(2, frame), {height: 200, gap: 50}, frame)).toEqual({
      page: 2,
      top: 100,
      next: {page: 2, y: 300, firstOnPage: false},
    });
  });

  it('puts a block that fits below the one before, its gap apart', () => {
    const placed = placeNext({page: 0, y: 300, firstOnPage: false}, {height: 200, gap: 50}, frame);
    expect(placed).toMatchObject({page: 0, top: 350});
  });

  it('moves a block that doesn\'t fit to the top of the next page', () => {
    const placed = placeNext({page: 0, y: 800, firstOnPage: false}, {height: 200, gap: 18}, frame);
    expect(placed).toMatchObject({page: 1, top: 100, next: {page: 1, y: 300}});
  });

  it('starts a new page for a block that starts a page, unless it is first on its page', () => {
    expect(placeNext({page: 0, y: 200, firstOnPage: false}, {height: 50, gap: 18, startsPage: true}, frame).page).toBe(1);
    expect(placeNext(stackStart(0, frame), {height: 50, gap: 18, startsPage: true}, frame).page).toBe(0);
  });

  it('never moves a block first on its page, even one taller than the page', () => {
    expect(placeNext(stackStart(3, frame), {height: 2000, gap: 18}, frame)).toMatchObject({page: 3, top: 100});
  });

  it('moves a heading whose next block wouldn\'t fit below it', () => {
    const cursor = {page: 0, y: 800, firstOnPage: false};
    // The heading fits (848 + 60 = 908), its paragraph after it doesn't (908 + 18 + 200 > 1000).
    expect(placeNext(cursor, {height: 60, gap: 48, keepWithNext: 218}, frame).page).toBe(1);
    expect(placeNext(cursor, {height: 60, gap: 48, keepWithNext: 50}, frame).page).toBe(0);
  });

  it('keeps a heading in place when it and its next block don\'t fit even on an empty page', () => {
    const cursor = {page: 0, y: 800, firstOnPage: false};
    expect(placeNext(cursor, {height: 60, gap: 48, keepWithNext: 900}, frame).page).toBe(0);
  });
});

describe('keepWithNextHeight', () => {
  const p = (height: number) => ({height, gap: 18});
  const h = (height: number) => ({height, gap: 48, heading: true});

  it('is the next block with its gap for a heading', () => {
    expect(keepWithNextHeight([h(60), p(200), p(300)], 0)).toBe(218);
  });

  it('takes a run of headings and the first block after it', () => {
    expect(keepWithNextHeight([h(60), h(50), p(200)], 0)).toBe(48 + 50 + 18 + 200);
    expect(keepWithNextHeight([h(60), h(50), p(200)], 1)).toBe(218);
  });

  it('is 0 for a paragraph and for a heading at the end', () => {
    expect(keepWithNextHeight([h(60), p(200)], 1)).toBe(0);
    expect(keepWithNextHeight([p(200), h(60)], 1)).toBe(0);
  });

  it('stops before a block that starts a page', () => {
    expect(keepWithNextHeight([h(60), {...p(200), startsPage: true}], 0)).toBe(0);
  });
});

describe('stackBoxes', () => {
  it('gives headings their gap and paragraphs theirs', () => {
    const {places, pageCount} = stackBoxes(
      [
        {id: 'a', height: 100, gap: 18},
        {id: 'h', height: 60, gap: 48, heading: true},
        {id: 'b', height: 100, gap: 18},
      ],
      frame,
      0,
    );
    expect(places.get('a')).toEqual({page: 0, top: 100});
    expect(places.get('h')).toEqual({page: 0, top: 248});
    expect(places.get('b')).toEqual({page: 0, top: 326});
    expect(pageCount).toBe(1);
  });

  it('moves a heading at a page\'s end to the next page with its paragraph', () => {
    const {places, pageCount} = stackBoxes(
      [
        {id: 'a', height: 700, gap: 18},
        {id: 'h', height: 60, gap: 48, heading: true},
        {id: 'b', height: 200, gap: 18},
      ],
      frame,
      4,
    );
    expect(places.get('h')).toEqual({page: 5, top: 100});
    expect(places.get('b')).toEqual({page: 5, top: 178});
    expect(pageCount).toBe(2);
  });

  it('places a run of headings taller than a page as it comes', () => {
    const {places} = stackBoxes(
      [
        {id: 'h1', height: 500, gap: 48, heading: true},
        {id: 'h2', height: 500, gap: 48, heading: true},
        {id: 'b', height: 100, gap: 18},
      ],
      frame,
      0,
    );
    expect(places.get('h1')).toEqual({page: 0, top: 100});
    expect(places.get('h2')?.page).toBe(1);
    expect(places.get('b')?.page).toBe(1);
  });

  it('counts no pages for no boxes', () => {
    expect(stackBoxes([], frame, 3).pageCount).toBe(0);
  });
});
