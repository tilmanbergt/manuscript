import {strayNote, strayStrokes} from '../../src/domain/strayMarks';

const rect = (left: number, top: number, width = 10, height = 10) => ({left, top, right: left + width, bottom: top + height});
const text = rect(100, 100, 1000, 200);

describe('small stray marks (#112)', () => {
  it('a lone dot away from the text is stray, one next to a textbox is not', () => {
    expect([...strayStrokes([rect(600, 900)], [text])]).toEqual([0]);
    expect([...strayStrokes([rect(600, 330)], [text])]).toEqual([]);
    expect([...strayStrokes([rect(600, 345)], [text])]).toEqual([0]);
    expect([...strayStrokes([rect(200, 150)], [text])]).toEqual([]);
  });

  it('a word made of small strokes is not stray, whatever their order', () => {
    const word = [0, 3, 1, 4, 2].map(index => rect(600 + index * 35, 900, 20, 30));
    expect(strayStrokes(word, [text]).size).toBe(0);
    expect([...strayStrokes([...word, rect(600, 1500)], [text])]).toEqual([5]);
  });

  it('up to 80 px is small', () => {
    expect(strayStrokes([rect(600, 900, 80, 80)], []).size).toBe(1);
    expect(strayStrokes([rect(600, 900, 81, 10)], []).size).toBe(0);
  });

  it('says what stays', () => {
    expect(strayNote(0)).toBeNull();
    expect(strayNote(1)).toBe('1 small mark stays in place');
    expect(strayNote(2)).toBe('2 small marks stay in place');
  });
});
