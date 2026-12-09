import {buildParagraphResult} from '../../../src/domain/markerDiff';
import {DEFAULT_PAGE_LAYOUT} from '../../../src/domain/pageLayout';
import {
  BEING_READ,
  NOT_READ,
  buildPageView,
  placeMarginSigns,
  placePageView,
  viewText,
  type PageTextbox,
  type PageViewInput,
} from '../../../src/domain/pageView/pageViewModel';

const page = {width: 1404, height: 1872};

function box(uuid: string, text: string, top: number, height = 100, extra: Partial<PageTextbox> = {}): PageTextbox {
  return {
    uuid,
    numInPage: 0,
    text,
    rect: {left: 100, top, right: 1100, bottom: top + height},
    fontSize: 30,
    fontPath: null,
    bold: false,
    heading: false,
    region: 'text',
    ...extra,
  };
}

function input(overrides: Partial<PageViewInput>): PageViewInput {
  return {textboxes: [], results: {}, newParagraphs: [], kindOf: {}, ...overrides};
}

describe('buildPageView', () => {
  it('draws an unchanged page as its text, unmarked', () => {
    const view = buildPageView(input({textboxes: [box('a', 'One.', 100), box('b', 'Two.', 250)]}));
    expect(view.map(viewText)).toEqual(['One.', 'Two.']);
    expect(view.every(paragraph => !paragraph.changed && paragraph.gaps.length === 0)).toBe(true);
  });

  it('shows new text bold with its op, and a removal as a gap mark', () => {
    const text = 'the quick brown fox';
    const result = buildParagraphResult(text, [
      {kind: 'replace', start: 4, end: 9, replacementText: 'slow', opId: 'r1'},
      {kind: 'delete', start: 10, end: 16, opId: 'd1'},
    ]);
    const [paragraph] = buildPageView(input({textboxes: [box('a', text, 100)], results: {a: result}}));
    expect(viewText(paragraph)).toBe('the slow fox');
    expect(paragraph.segments).toEqual([{text: 'the '}, {text: 'slow', style: 'inserted', op: 'r1'}, {text: ' fox'}]);
    expect(paragraph.gaps).toEqual([{opId: 'd1', index: result.at.d1}]);
    expect(paragraph.changed).toBe(true);
  });

  it('shows a change that only puts in a space as a place between words, like a removal', () => {
    const text = 'the redcar is fast';
    const result = buildParagraphResult(text, [{kind: 'replace', start: 7, end: 7, replacementText: ' ', opId: 's1'}]);
    const [paragraph] = buildPageView(input({textboxes: [box('a', text, 100)], results: {a: result}, kindOf: {s1: 'space'}}));
    expect(viewText(paragraph)).toBe('the red car is fast');
    expect(paragraph.gaps).toEqual([{opId: 's1', index: 7}]);
  });

  it('shows a swap italic', () => {
    const result = {segments: [{text: 'b a', style: 'inserted' as const, op: 's1'}, {text: ' c'}], at: {s1: 0}};
    const [paragraph] = buildPageView(input({textboxes: [box('a', 'a b c', 100)], results: {a: result}, kindOf: {s1: 'swap'}}));
    expect(paragraph.segments[0]).toEqual({text: 'b a', style: 'moved', op: 's1'});
  });

  it('puts the fixed placeholder for handwriting not read yet', () => {
    const result = {segments: [{text: 'x '}, {text: '‹replacement ③ being recognized…›', style: 'muted' as const, op: 'p1'}], at: {p1: 2}};
    const failed = {segments: [{text: '‹replacement ④ not recognized›', style: 'muted' as const, op: 'p2'}], at: {p2: 0}};
    const view = buildPageView(
      input({textboxes: [box('a', 'x y', 100), box('b', 'z', 300)], results: {a: result, b: failed}, pendingReading: {p2: false}}),
    );
    expect(view[0].segments[1]).toEqual({text: BEING_READ, style: 'muted', op: 'p1'});
    expect(view[1].segments[0]).toEqual({text: NOT_READ, style: 'muted', op: 'p2'});
  });

  it('puts a new paragraph after its paragraph, or before one, at its width', () => {
    const view = buildPageView(
      input({
        textboxes: [box('a', 'A', 100), box('b', 'B', 300)],
        newParagraphs: [
          {opId: 'i1', segments: [{text: 'New', style: 'inserted'}], afterUuid: 'a', beforeUuid: 'b', left: 120, width: 800, fontSize: 30, fontPath: null, bold: false},
          {opId: 'i0', segments: [{text: 'First', style: 'inserted'}], afterUuid: null, beforeUuid: 'a', left: 100, width: 1000, fontSize: 30, fontPath: null, bold: false},
          {opId: 'i2', segments: [{text: 'Also', style: 'inserted'}], afterUuid: 'a', beforeUuid: null, left: 100, width: 1000, fontSize: 30, fontPath: null, bold: false},
        ],
      }),
    );
    expect(view.map(paragraph => paragraph.id)).toEqual(['i0', 'a', 'i1', 'i2', 'b']);
    expect(view[2].segments).toEqual([{text: 'New', style: 'inserted', op: 'i1'}]);
    expect(view[2].rect).toEqual({left: 120, top: 200, right: 920, bottom: 200});
    expect(view[2].fixed).toBe(false);
  });

  it('keeps "Insert right here" as a new box and aside boxes where they are', () => {
    const view = buildPageView(
      input({
        textboxes: [box('a', 'A', 100), box('s', 'Aside', 1500, 80, {region: 'aside'})],
        newParagraphs: [{opId: 'h1', segments: [{text: 'Here', style: 'inserted'}], afterUuid: 'a', beforeUuid: null, left: 300, width: 600, fontSize: 30, fontPath: null, bold: false, top: 900}],
      }),
    );
    expect(view.find(paragraph => paragraph.id === 'h1')).toMatchObject({fixed: true, rect: {top: 900}});
    expect(view.find(paragraph => paragraph.id === 's')).toMatchObject({fixed: true, region: 'aside'});
  });
});

describe('placePageView', () => {
  const layout = DEFAULT_PAGE_LAYOUT;

  it('stacks from the first paragraph with the layout gaps; a grown paragraph pushes the next', () => {
    const view = buildPageView(input({textboxes: [box('a', 'A', 150), box('h', 'Head', 300, 60, {heading: true}), box('b', 'B', 400)]}));
    const heights = new Map([['a', 200], ['h', 60], ['b', 100]]);
    const placed = placePageView(view, heights, layout, page);
    expect(placed.tops.get('a')).toBe(150);
    expect(placed.tops.get('h')).toBe(150 + 200 + layout.headingGap);
    expect(placed.tops.get('b')).toBe(150 + 200 + layout.headingGap + 60 + layout.blockGap);
    expect(placed.fit).toBe(1);
  });

  it('keeps aside paragraphs at their place', () => {
    const view = buildPageView(input({textboxes: [box('a', 'A', 150), box('s', 'S', 1500, 80, {region: 'aside'})]}));
    const placed = placePageView(view, new Map([['a', 100], ['s', 80]]), layout, page);
    expect(placed.tops.get('s')).toBe(1500);
  });

  it('shrinks the drawing when the text runs past the page, never cutting it', () => {
    const view = buildPageView(input({textboxes: [box('a', 'A', 100), box('b', 'B', 300)]}));
    const placed = placePageView(view, new Map([['a', 1500], ['b', 600]]), layout, page);
    expect(placed.height).toBe(100 + 1500 + layout.blockGap + 600);
    expect(placed.fit).toBeCloseTo(page.height / placed.height);
  });
});

describe('placeMarginSigns', () => {
  it('puts a To decide item beside its paragraph at the same share, a note at its paragraph top or the nearest one', () => {
    const view = buildPageView(input({textboxes: [box('a', 'A', 100, 100), box('b', 'B', 400, 200)]}));
    const heights = new Map([['a', 300], ['b', 200]]);
    const placed = placePageView(view, heights, DEFAULT_PAGE_LAYOUT, page);
    const signs = placeMarginSigns(
      view,
      placed,
      heights,
      [
        {key: 'q1', rect: {left: 0, top: 140, right: 10, bottom: 160}},
        {key: 'q2', rect: {left: 0, top: 340, right: 10, bottom: 350}},
        {key: 'gone', rect: null},
      ],
      [
        {key: 'n1', kind: 'comment', paragraphUuid: 'b', rect: {left: 1200, top: 410, right: 1300, bottom: 450}},
        {key: 'n2', kind: 'image', paragraphUuid: null, rect: {left: 1200, top: 1300, right: 1300, bottom: 1400}},
      ],
    );
    const bTop = placed.tops.get('b') as number;
    expect(signs).toEqual([
      {kind: 'decide', key: 'q1', y: 100 + 0.5 * 300},
      {kind: 'decide', key: 'q2', y: bTop},
      {kind: 'comment', key: 'n1', y: bTop},
      {kind: 'image', key: 'n2', y: bTop},
    ]);
  });
});

describe('joins', () => {
  it('puts the lower paragraph into the upper one, as Apply does, with a gap mark where they meet', () => {
    const view = buildPageView(
      input({
        textboxes: [box('a', 'The end of a ', 100), box('b', '  next one.', 250), box('c', 'Other.', 400)],
        joins: [{opId: 'j1', upperUuid: 'a', lowerUuid: 'b', removeHyphen: false}],
      }),
    );
    expect(view.map(paragraph => paragraph.id)).toEqual(['a', 'c']);
    expect(viewText(view[0])).toBe('The end of a next one.');
    expect(view[0].gaps).toEqual([{opId: 'j1', index: 12}]);
    expect(view[0].changed).toBe(true);
  });

  it('drops the hyphen without a space, and follows a chain of joins', () => {
    const view = buildPageView(
      input({
        textboxes: [box('a', 'hyphen-', 100), box('b', 'ated', 250), box('c', 'word', 400)],
        joins: [
          {opId: 'j1', upperUuid: 'a', lowerUuid: 'b', removeHyphen: true},
          {opId: 'j2', upperUuid: 'a', lowerUuid: 'c', removeHyphen: false},
        ],
      }),
    );
    expect(view.map(viewText)).toEqual(['hyphenated word']);
    expect(view[0].gaps.map(gap => gap.opId)).toEqual(['j1', 'j2']);
  });
});
