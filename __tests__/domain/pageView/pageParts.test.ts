import {pageParts, partOf} from '../../../src/domain/pageView/pageParts';

const row = (top: number, height = 20) => ({top, bottom: top + height});

describe('pageParts', () => {
  it('keeps a column that fits in one part', () => {
    expect(pageParts([row(0), row(20), row(40)], 100)).toEqual([{top: 0, bottom: 60}]);
  });

  it('cuts only between whole rows', () => {
    const parts = pageParts([row(0), row(20), row(40), row(60)], 50);
    expect(parts).toEqual([
      {top: 0, bottom: 40},
      {top: 40, bottom: 80},
    ]);
  });

  it('counts the gap before a paragraph with its first row, and starts a part at that row, not the gap', () => {
    // Two lines, a 30 dp gap, two lines.
    const parts = pageParts([row(0), row(20), row(70), row(90)], 60);
    expect(parts).toEqual([
      {top: 0, bottom: 40},
      {top: 70, bottom: 110},
    ]);
  });

  it('gives a row higher than a part a part of its own', () => {
    expect(pageParts([row(0), row(20, 200), row(220)], 100)).toEqual([
      {top: 0, bottom: 20},
      {top: 20, bottom: 220},
      {top: 220, bottom: 240},
    ]);
  });

  it('has one empty part for no rows', () => {
    expect(pageParts([], 100)).toEqual([{top: 0, bottom: 0}]);
  });
});

describe('partOf', () => {
  const parts = [
    {top: 0, bottom: 40},
    {top: 70, bottom: 110},
  ];
  it('finds the part that holds a place; before the start the first, past the end the last', () => {
    expect(partOf(parts, 10)).toBe(0);
    expect(partOf(parts, 55)).toBe(0);
    expect(partOf(parts, 70)).toBe(1);
    expect(partOf(parts, 500)).toBe(1);
    expect(partOf(parts, -5)).toBe(0);
  });
});
