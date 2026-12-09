import {pageDecide, signOfDecide, type DecideInput} from '../../../src/domain/pageView/pageDecide';

const item = (key: string, kind: DecideInput['kind'], number?: number | null): DecideInput => ({key, kind, summary: `S ${key}`, reason: `R ${key}`, number});

describe('pageDecide', () => {
  it('lists every decision under the text and keeps only an unsure place inline', () => {
    const result = pageDecide([item('a', 'placeOpen', 2), item('b', 'noMark', 6), item('c', 'unclear')]);
    expect(result.inline).toEqual(['a']);
    expect(result.rows).toEqual([
      {key: 'b', text: 'S b', reason: 'R b', sign: '6?'},
      {key: 'c', text: 'S c', reason: 'R c', sign: '?'},
    ]);
    expect(result.more).toBe(0);
  });

  it('shows the first rows of a long list and how many more there are', () => {
    const result = pageDecide(['a', 'b', 'c', 'd', 'e', 'f'].map(key => item(key, 'unclear')), 4);
    expect(result.rows.map(row => row.key)).toEqual(['a', 'b', 'c', 'd']);
    expect(result.more).toBe(2);
  });

  it('signs numbered text with its number and a question mark', () => {
    expect(signOfDecide({number: 3})).toBe('3?');
    expect(signOfDecide({number: null})).toBe('?');
    expect(signOfDecide({})).toBe('?');
  });
});
