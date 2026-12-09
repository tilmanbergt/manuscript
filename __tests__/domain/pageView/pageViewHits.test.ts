import {drawnX, hitTest, measuredX, type PlacedLine, type PlacedSign} from '../../../src/domain/pageView/pageViewHits';
import type {ViewLine} from '../../../src/domain/pageView/pageViewLines';

function line(index: number, spans: ViewLine['spans'], gaps: ViewLine['gaps'] = []): ViewLine {
  return {index, start: 0, end: 0, top: index * 40, bottom: index * 40 + 40, left: 0, right: 500, segments: [], spans, gaps};
}

const tolerance = {sign: 22, line: 8, gap: 12};
const at = (l: ViewLine, drawn?: PlacedLine['drawn']): PlacedLine => ({line: l, originX: 100, originY: 200, ...(drawn ? {drawn} : {})});

describe('hitTest', () => {
  const lines = [
    at(line(0, [{opId: 'bold', left: 100, right: 160}, {opId: 'near', left: 200, right: 220}])),
    at(line(1, [], [{opId: 'gap', x: 300}])),
    at(line(2, [])),
  ];
  const signs: PlacedSign[] = [
    {kind: 'decide', key: 'q', x: 60, y: 220},
    {kind: 'comment', key: 'n', x: 700, y: 260},
  ];

  it('opens a change tapped on its word', () => {
    expect(hitTest(lines, signs, {x: 230, y: 215}, tolerance)).toEqual({kind: 'change', opId: 'bold'});
  });

  it('between two changes, the nearest', () => {
    expect(hitTest(lines, signs, {x: 295, y: 215}, tolerance)).toEqual({kind: 'change', opId: 'near'});
  });

  it('a gap counts a little to each side, and a tap just below a line counts for it', () => {
    expect(hitTest(lines, signs, {x: 410, y: 250}, tolerance)).toEqual({kind: 'change', opId: 'gap'});
    expect(hitTest(lines, signs, {x: 400, y: 285}, tolerance)).toEqual({kind: 'change', opId: 'gap'});
  });

  it('margin signs come first', () => {
    expect(hitTest(lines, signs, {x: 70, y: 230}, tolerance)).toEqual({kind: 'decide', key: 'q'});
    expect(hitTest(lines, signs, {x: 690, y: 250}, tolerance)).toEqual({kind: 'note', key: 'n'});
  });

  it('a change marker in the margin opens its change; of close markers the nearest', () => {
    const markers: PlacedSign[] = [
      {kind: 'change', key: 'first', x: -42, y: 220},
      {kind: 'change', key: 'second', x: -22, y: 220},
    ];
    expect(hitTest([], markers, {x: -25, y: 222}, tolerance)).toEqual({kind: 'change', opId: 'second'});
    expect(hitTest([], markers, {x: -40, y: 218}, tolerance)).toEqual({kind: 'change', opId: 'first'});
  });

  it('plain text opens nothing', () => {
    expect(hitTest(lines, signs, {x: 550, y: 215}, tolerance)).toBeNull();
    expect(hitTest(lines, signs, {x: 300, y: 300}, tolerance)).toBeNull();
  });

  it('maps a tap onto a narrower drawn line in proportion', () => {
    const narrow = [at(line(0, [{opId: 'end', left: 450, right: 500}]), {left: 100, width: 250})];
    // Drawn at half width: the measured 450–500 is drawn at 325–350.
    expect(hitTest(narrow, [], {x: 340, y: 215}, tolerance)).toEqual({kind: 'change', opId: 'end'});
    expect(measuredX(narrow[0], 340)).toBe(480);
    expect(drawnX(narrow[0], 480)).toBe(340);
  });
});
