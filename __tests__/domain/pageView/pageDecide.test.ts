import {decideOrder, decideRows, signOfDecide, type DecideInput} from '../../../src/domain/pageView/pageDecide';

const item = (key: string, kind: DecideInput['kind'], extra: Partial<DecideInput> = {}): DecideInput => ({key, kind, summary: `S ${key}`, reason: `R ${key}`, ...extra});

describe('decideRows', () => {
  it('lists every item, also a place not found, with what it is and why', () => {
    const rows = decideRows([item('a', 'placeOpen', {number: 2}), item('b', 'noMark', {number: 6}), item('c', 'unclear'), item('d', 'noParagraph')]);
    expect(rows.map(row => [row.key, row.head, row.sign])).toEqual([
      ['a', 'S a · R a', '2?'],
      ['b', 'S b · R b', '6?'],
      ['c', 'S c · R c', '?'],
      ['d', 'S d · R d', '?'],
    ]);
  });

  it('shows the whole recognized text of tagged text in bold', () => {
    const long = 'softly and slowly, as if the whole house were listening to the rain and nobody wanted to speak';
    const [row] = decideRows([item('b', 'noMark', {number: 6, newText: {status: 'ready', text: long}})]);
    expect(row.segments).toEqual([{text: long, style: 'inserted'}]);
  });

  it("shows the page's placeholder while the text is read or when it has none", () => {
    const [reading] = decideRows([item('b', 'noMark', {number: 7, newText: {status: 'recognizing', text: ''}})]);
    expect(reading.segments).toEqual([{text: '‹insertion 7 being recognized…›', style: 'muted'}]);
    const [failed] = decideRows([item('b', 'noMark', {number: 7, newText: {status: 'failed', text: ''}})]);
    expect(failed.segments[0].style).toBe('muted');
    expect(failed.segments[0].text).toContain('not recognized');
  });

  it('names the words at the place: what a replacement is for, what an unclear mark is near', () => {
    const [open] = decideRows([item('a', 'placeOpen', {number: 4, words: 'still felt thin', newText: {status: 'ready', text: 'thinner'}})]);
    expect(open.segments).toEqual([
      {text: 'thinner', style: 'inserted'},
      {text: ' for "still felt thin"', style: 'muted'},
    ]);
    const [unclear] = decideRows([item('c', 'unclear', {words: ' the boats '})]);
    expect(unclear.segments).toEqual([{text: 'near "the boats"'}]);
    const [none] = decideRows([item('d', 'noParagraph', {words: ''})]);
    expect(none.segments).toEqual([]);
  });

  it('lists the rows top to bottom by their place, items without a place last', () => {
    const at = (key: string, top: number | null): DecideInput => item(key, 'unclear', {rect: top === null ? null : {top}});
    const items = [at('low', 900), at('none', null), at('high', 100), at('middle', 500)];
    expect(decideRows(items).map(row => row.key)).toEqual(['high', 'middle', 'low', 'none']);
    expect(decideOrder(items)).toEqual(['high', 'middle', 'low', 'none']);
  });

  it('signs numbered text with its number and a question mark', () => {
    expect(signOfDecide({number: 3})).toBe('3?');
    expect(signOfDecide({number: null})).toBe('?');
    expect(signOfDecide({})).toBe('?');
  });
});
