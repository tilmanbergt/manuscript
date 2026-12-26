import {columnSigns, FRAME, lineHit, pageFrame} from '../../../src/domain/pageView/pageFrame';

describe('pageFrame', () => {
  const room = {width: 994, height: 1100};

  it('starts the text at the fixed left and leaves at least the panel share', () => {
    const frame = pageFrame({left: 100, top: 200, right: 1300, bottom: 1000}, room);
    expect(frame.offsetX + 100 * frame.scale).toBeCloseTo(FRAME.textLeft);
    expect(frame.offsetY + 200 * frame.scale).toBeCloseTo(FRAME.textTop);
    expect(frame.panelWidth).toBeGreaterThanOrEqual(Math.floor(room.width * FRAME.panelShare));
    expect(frame.columnX).toBeLessThan(room.width);
  });

  it('fits a long page by height and the panel starts right after the narrower text', () => {
    const frame = pageFrame({left: 100, top: 0, right: 1300, bottom: 3000}, room);
    expect(frame.textBottom).toBeLessThanOrEqual(room.height + 0.01);
    expect(frame.panelX).toBe(Math.round(FRAME.textLeft + 1200 * frame.scale + 2));
    expect(frame.panelWidth).toBeGreaterThan(room.width * FRAME.panelShare);
  });

  it('keeps room below the text when asked', () => {
    const without = pageFrame({left: 0, top: 0, right: 1000, bottom: 3000}, room);
    const withRoom = pageFrame({left: 0, top: 0, right: 1000, bottom: 3000}, room, 200);
    expect(withRoom.textBottom).toBeLessThanOrEqual(room.height - 200 + 0.01);
    expect(withRoom.scale).toBeLessThan(without.scale);
  });
});

describe('columnSigns', () => {
  const lines = [
    {top: 0, bottom: 20, opIds: ['a', 'b']},
    {top: 20, bottom: 40, opIds: []},
    {top: 40, bottom: 60, opIds: ['c', 'd', 'e', 'f', 'g']},
  ];

  it('puts a line\'s changes left to right, at most three and "+n"', () => {
    const signs = columnSigns(lines, [], 500);
    expect(signs.filter(sign => sign.y === 10).map(sign => [sign.key, sign.x])).toEqual([
      ['a', 500],
      ['b', 500 + FRAME.step],
    ]);
    const third = signs.filter(sign => sign.y === 50);
    expect(third.map(sign => sign.kind)).toEqual(['change', 'change', 'change', 'more']);
    expect(third[3].opIds).toEqual(['f', 'g']);
  });

  it('puts "?" and notes after the changes of their line, or on a line of their own', () => {
    const signs = columnSigns(lines, [{kind: 'comment', key: 'n1', y: 5}, {kind: 'decide', key: 'q', y: 30}, {kind: 'image', key: 'i', y: 300}], 500);
    expect(signs.find(sign => sign.key === 'n1')).toMatchObject({x: 500 + 2 * FRAME.step, y: 10});
    expect(signs.find(sign => sign.key === 'q')).toMatchObject({x: 500, y: 30});
    expect(signs.find(sign => sign.key === 'i')).toMatchObject({x: 500, y: 300});
  });
});

describe('lineHit', () => {
  const lines = [
    {top: 0, bottom: 20, opIds: ['a', 'b']},
    {top: 20, bottom: 40, opIds: []},
  ];
  it('opens the first change of the line tapped', () => {
    expect(lineHit(lines, 10)).toBe('a');
  });
  it('opens nothing on a line without changes or beside the text', () => {
    expect(lineHit(lines, 30)).toBeNull();
    expect(lineHit(lines, 80)).toBeNull();
  });
});
