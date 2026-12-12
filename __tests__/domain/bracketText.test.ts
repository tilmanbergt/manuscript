import {bracketBadgeRect, bracketCandidateIndexes, bracketFingerprint, bracketPlan, findBrackets, finishesBracketSign} from '../../src/domain/bracketFind';
import type {MarkStroke, Point} from '../../src/domain/marks/markStroke';
import {analyzeBracket, isPlus, pairBrackets} from '../../src/domain/marks/shapes/bracket';
import {analyzeCaret} from '../../src/domain/marks/shapes/caret';
import {pageStrokeOf, type RecordEntry} from '../../src/domain/penUpRecord';

/** Points every few pixels along straight segments between the corners. */
function path(...corners: Array<[number, number]>): Point[] {
  const points: Point[] = [];
  for (let index = 0; index < corners.length - 1; index += 1) {
    const [x1, y1] = corners[index];
    const [x2, y2] = corners[index + 1];
    const steps = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 4));
    for (let step = 0; step < steps; step += 1) {
      points.push({x: x1 + ((x2 - x1) * step) / steps, y: y1 + ((y2 - y1) * step) / steps});
    }
  }
  const [x, y] = corners[corners.length - 1];
  points.push({x, y});
  return points;
}

function rectOf(points: Point[]) {
  return {
    left: Math.min(...points.map(p => p.x)),
    top: Math.min(...points.map(p => p.y)),
    right: Math.max(...points.map(p => p.x)),
    bottom: Math.max(...points.map(p => p.y)),
  };
}

let counter = 0;
function stroke(points: Point[]): MarkStroke {
  counter += 1;
  return {id: `s${counter}`, numInPage: counter, rect: rectOf(points), points, straightLine: false};
}

/** Renumbers strokes in the given (writing) order. */
function inOrder(strokes: MarkStroke[]): MarkStroke[] {
  return strokes.map((item, index) => ({...item, numInPage: index + 1}));
}

function circle(cx: number, cy: number, r: number): Point[] {
  const points: Point[] = [];
  for (let step = 0; step <= 24; step += 1) {
    const angle = (step / 24) * 2 * Math.PI - Math.PI / 2;
    points.push({x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle)});
  }
  return points;
}

/** A word of handwriting: a small wave. */
function word(x: number, y: number, width = 60): Point[] {
  const points: Point[] = [];
  for (let dx = 0; dx <= width; dx += 4) {
    points.push({x: x + dx, y: y + (Math.floor(dx / 8) % 2 === 0 ? 0 : -20)});
  }
  return points;
}

/** Handwriting that is no mark: a tall zigzag like an "m". */
function scribble(x: number, y: number): Point[] {
  return path([x, y], [x + 8, y - 45], [x + 16, y], [x + 24, y - 45], [x + 32, y], [x + 40, y - 45]);
}

const TAKEN = {strikes: [], carets: []};

// From Tilman's writing sample (page pixels): the tall `[` (450 high, top hook 60, bottom hook 100
// rising 30), the `]` (390 high), one-line brackets of 115-140 with hooks of 35-45.
const TALL_OPEN = path([290, 127], [232, 127], [222, 575], [318, 545]);
const TALL_CLOSE = path([1190, 117], [1245, 117], [1248, 505], [1190, 505]);
const LINE_OPEN = path([545, 655], [500, 655], [498, 797], [545, 797]);
const LINE_CLOSE = path([1035, 662], [1075, 666], [1072, 787], [1037, 785]);

describe('bracket shapes', () => {
  it('reads [ and ] from the writing sample', () => {
    expect(analyzeBracket(TALL_OPEN)?.side).toBe('open');
    expect(analyzeBracket(TALL_CLOSE)?.side).toBe('close');
    expect(analyzeBracket(LINE_OPEN)?.side).toBe('open');
    expect(analyzeBracket(LINE_CLOSE)?.side).toBe('close');
  });

  it('reads a bracket drawn from either end, slanted a little, with a rounded corner', () => {
    expect(analyzeBracket([...LINE_OPEN].reverse())?.side).toBe('open');
    expect(analyzeBracket(path([560, 100], [520, 100], [505, 240], [512, 248], [560, 248]))?.side).toBe('open');
  });

  it('reads a small bracket down to 40 high', () => {
    expect(analyzeBracket(path([130, 100], [110, 100], [110, 140], [130, 140]))?.side).toBe('open');
    expect(analyzeBracket(path([130, 100], [110, 100], [110, 130], [130, 130]))).toBeNull();
  });

  it('refuses a parenthesis, an L, a caret, a step, a strike and hooks too short', () => {
    const paren: Point[] = [];
    for (let step = 0; step <= 30; step += 1) {
      const angle = ((step / 30) * 66 - 33) * (Math.PI / 180);
      paren.push({x: 130 - 100 * Math.cos(angle), y: 55 + 100 * Math.sin(angle)});
    }
    expect(analyzeBracket(paren)).toBeNull();
    expect(analyzeBracket(path([0, 0], [0, 120], [60, 120]))).toBeNull();
    expect(analyzeBracket(path([0, 0], [30, 60], [60, 0]))).toBeNull();
    expect(analyzeBracket(path([0, 120], [40, 120], [40, 0], [80, 0]))).toBeNull();
    expect(analyzeBracket(path([0, 50], [300, 52]))).toBeNull();
    expect(analyzeBracket(path([8, 0], [0, 0], [0, 120], [8, 120]))).toBeNull();
  });

  it('refuses a hook that runs steeply instead of flat', () => {
    expect(analyzeBracket(path([60, 60], [10, 0], [10, 200], [60, 200]))).toBeNull();
  });

  it('pairs [ and ] in either order, about the same height', () => {
    const open = analyzeBracket(TALL_OPEN);
    const close = analyzeBracket(TALL_CLOSE);
    expect(open && close && pairBrackets(open, close)).not.toBeNull();
    expect(open && close && pairBrackets(close, open)).not.toBeNull();
    const short = analyzeBracket(LINE_CLOSE);
    expect(open && short && pairBrackets(open, short)).toBeNull();
    expect(open && pairBrackets(open, open)).toBeNull();
  });

  it('reads a + as two crossing strokes, not one alone or two apart', () => {
    const across = stroke(path([145, 350], [185, 352]));
    const down = stroke(path([164, 330], [165, 370]));
    expect(isPlus(across, down)).toBe(true);
    expect(isPlus(across, stroke(path([200, 330], [201, 370])))).toBe(false);
    expect(isPlus(across, stroke(path([150, 352], [190, 354])))).toBe(false);
  });

  it('reads a + with a long upright stroke, as written on the device (101 px by 68 px)', () => {
    const upright = stroke(path([255, 1543], [256, 1644]));
    const across = stroke(path([219, 1592], [287, 1594]));
    expect(isPlus(upright, across)).toBe(true);
    // A stroke longer than a sign is never part of one.
    expect(isPlus(stroke(path([255, 1450], [256, 1740])), across)).toBe(false);
  });
});

/** Four words of handwriting on three lines inside the tall brackets. */
const textLines = () => [stroke(word(290, 200)), stroke(word(400, 200)), stroke(word(290, 290)), stroke(word(290, 380))];

describe('findBrackets', () => {

  it('finds the text, and + makes it a new paragraph', () => {
    const text = textLines();
    const strokes = inOrder([...text, stroke(TALL_OPEN), stroke(TALL_CLOSE), stroke(path([145, 350], [185, 352])), stroke(path([164, 330], [165, 370]))]);
    const finds = findBrackets(strokes, TAKEN);
    expect(finds).toHaveLength(1);
    expect(finds[0].outcome).toBe('here');
    expect(finds[0].text.map(item => item.id)).toEqual(strokes.slice(0, 4).map(item => item.id));
    const badge = bracketBadgeRect(finds[0]);
    expect(badge.right).toBeLessThanOrEqual(145);
  });

  it('takes the brackets in the other order, with the sign before them', () => {
    const text = textLines();
    const strokes = inOrder([...text, stroke(path([145, 350], [185, 352])), stroke(path([164, 330], [165, 370])), stroke(TALL_CLOSE), stroke(TALL_OPEN)]);
    expect(findBrackets(strokes, TAKEN)[0]?.outcome).toBe('here');
  });

  it('without a sign the text waits', () => {
    const strokes = inOrder([...textLines(), stroke(TALL_OPEN), stroke(TALL_CLOSE)]);
    expect(findBrackets(strokes, TAKEN)[0]?.outcome).toBe('noSign');
  });

  it('a circle takes the caret written right before the text', () => {
    const caretPoints = path([700, 60], [715, 40], [730, 60]);
    expect(analyzeCaret(caretPoints)).not.toBeNull();
    const strokes = inOrder([
      stroke(word(100, 50)),
      stroke(caretPoints),
      stroke(word(560, 740, 120)),
      stroke(word(720, 740, 120)),
      stroke(LINE_OPEN),
      stroke(LINE_CLOSE),
      stroke(circle(445, 735, 30)),
    ]);
    const finds = findBrackets(strokes, TAKEN);
    expect(finds[0]?.outcome).toBe('mark');
    expect(finds[0]?.reading?.strokes).toEqual([strokes[1].id]);
    const badge = bracketBadgeRect(finds[0]);
    expect(badge.left).toBeLessThan(415);
    expect(badge.right).toBeGreaterThan(475);
  });

  it('a circle takes a caret written between the text and the brackets', () => {
    const strokes = inOrder([
      stroke(word(560, 740, 120)),
      stroke(path([700, 60], [715, 40], [730, 60])),
      stroke(LINE_OPEN),
      stroke(LINE_CLOSE),
      stroke(circle(445, 735, 30)),
    ]);
    expect(findBrackets(strokes, TAKEN)[0]?.outcome).toBe('mark');
  });

  it('a circle with the mark written too early leaves the text waiting', () => {
    const strokes = inOrder([
      stroke(path([700, 60], [715, 40], [730, 60])),
      ...Array.from({length: 7}, (_, index) => stroke(scribble(100 + index * 70, 1500))),
      stroke(word(560, 740, 120)),
      stroke(LINE_OPEN),
      stroke(LINE_CLOSE),
      stroke(circle(445, 735, 30)),
    ]);
    expect(findBrackets(strokes, TAKEN)[0]?.outcome).toBe('noMark');
  });

  it('a + keeps the text a new paragraph even with a caret right before it', () => {
    const strokes = inOrder([
      stroke(path([700, 60], [715, 40], [730, 60])),
      stroke(word(560, 740, 120)),
      stroke(LINE_OPEN),
      stroke(LINE_CLOSE),
      stroke(path([440, 725], [480, 727])),
      stroke(path([460, 705], [461, 745])),
    ]);
    expect(findBrackets(strokes, TAKEN)[0]?.outcome).toBe('here');
  });

  it('brackets that are not written one right after the other are handwriting', () => {
    const strokes = inOrder([stroke(LINE_OPEN), stroke(word(560, 740, 120)), stroke(LINE_CLOSE)]);
    expect(findBrackets(strokes, TAKEN)).toHaveLength(0);
  });

  it('brackets without handwriting inside are none', () => {
    expect(findBrackets(inOrder([stroke(LINE_OPEN), stroke(LINE_CLOSE)]), TAKEN)).toHaveLength(0);
  });

  it('reads points only for bracket-sized strokes next to each other', () => {
    const rects = [rectOf(word(0, 50)), rectOf(LINE_OPEN), rectOf(LINE_CLOSE), rectOf(word(0, 90)), rectOf(TALL_OPEN)];
    expect(bracketCandidateIndexes(rects)).toEqual([1, 2]);
  });

  it('the fingerprint changes when a stroke is added or erased', () => {
    const a = {left: 1, top: 2, right: 3, bottom: 4};
    const b = {left: 5, top: 6, right: 7, bottom: 8};
    expect(bracketFingerprint([a, b])).toBe(bracketFingerprint([b, a]));
    expect(bracketFingerprint([a])).not.toBe(bracketFingerprint([a, b]));
  });
});

describe('bracketPlan', () => {
  const plus = () => [stroke(path([145, 350], [185, 352])), stroke(path([164, 330], [165, 370]))];

  it('+ is a new paragraph right here; brackets and + go with the text', () => {
    const strokes = inOrder([...textLines(), stroke(TALL_OPEN), stroke(TALL_CLOSE), ...plus()]);
    const plan = bracketPlan(findBrackets(strokes, TAKEN)[0]);
    expect(plan).toMatchObject({kind: 'insertion', here: true, bracket: null, markIds: []});
    expect(plan.textIds).toEqual(strokes.slice(0, 4).map(item => item.id));
    expect(plan.frameIds).toEqual(strokes.slice(4).map(item => item.id));
  });

  it('a circle with a caret is an insertion at the caret, the caret its mark', () => {
    const caret = stroke(path([700, 60], [715, 40], [730, 60]));
    const strokes = inOrder([caret, stroke(word(560, 740, 120)), stroke(LINE_OPEN), stroke(LINE_CLOSE), stroke(circle(445, 735, 30))]);
    const plan = bracketPlan(findBrackets(strokes, TAKEN)[0]);
    expect(plan).toMatchObject({kind: 'insertion', here: false, bracket: null, markIds: [strokes[0].id]});
    expect(plan.frameIds).toHaveLength(3);
  });

  it('text that waits says why', () => {
    const noSign = inOrder([...textLines(), stroke(TALL_OPEN), stroke(TALL_CLOSE)]);
    expect(bracketPlan(findBrackets(noSign, TAKEN)[0])).toMatchObject({kind: 'unpaired', bracket: 'noSign'});
    const noMark = inOrder([stroke(word(560, 740, 120)), stroke(LINE_OPEN), stroke(LINE_CLOSE), stroke(circle(445, 735, 30))]);
    expect(bracketPlan(findBrackets(noMark, TAKEN)[0])).toMatchObject({kind: 'unpaired', bracket: 'noMark', markIds: []});
  });
});

describe('finishesBracketSign', () => {
  const across = () => stroke(path([145, 350], [185, 352]));
  const down = () => stroke(path([164, 330], [165, 370]));

  it('the second stroke of + right after the brackets finishes them; the first does not', () => {
    const strokes = inOrder([...textLines(), stroke(TALL_OPEN), stroke(TALL_CLOSE), across(), down()]);
    expect(finishesBracketSign(strokes)).toBe(true);
    expect(finishesBracketSign(strokes.slice(0, -1))).toBe(false);
  });

  it('brackets alone wait for their sign', () => {
    expect(finishesBracketSign(inOrder([...textLines(), stroke(TALL_OPEN), stroke(TALL_CLOSE)]))).toBe(false);
  });

  it('a circle after the brackets, or the brackets after the sign, finish them', () => {
    expect(finishesBracketSign(inOrder([stroke(word(560, 740, 120)), stroke(LINE_OPEN), stroke(LINE_CLOSE), stroke(circle(445, 735, 30))]))).toBe(true);
    expect(finishesBracketSign(inOrder([...textLines(), across(), down(), stroke(TALL_CLOSE), stroke(TALL_OPEN)]))).toBe(true);
  });

  it('handwriting after the sign does not finish them again', () => {
    expect(finishesBracketSign(inOrder([...textLines(), stroke(TALL_OPEN), stroke(TALL_CLOSE), across(), down(), stroke(word(300, 900))]))).toBe(false);
  });
});

describe('brackets from the pen-up record', () => {
  const size = {width: 1404, height: 1872};
  const maxX = 20967;
  const maxY = 15725;
  /** A stroke as the pen-up record notes it: pen coordinates, and NOTE's rect in those too. */
  const recorded = (num: number, points: Point[]): RecordEntry => {
    const pen = points.map(p => ({x: (p.y * maxX) / size.height, y: maxY - (p.x * maxY) / size.width}));
    return {
      at: num,
      notePath: 'A.note',
      page: 1,
      num,
      rect: rectOf(pen),
      kind: 'stroke',
      thickness: 400,
      penColor: 0,
      penType: 10,
      layerNum: 0,
      maxX,
      maxY,
      points: pen,
      pressures: null,
      error: null,
    };
  };
  const shapes = [word(290, 200), word(400, 200), TALL_OPEN, TALL_CLOSE, path([145, 350], [185, 352]), path([164, 330], [165, 370])];

  it('reads the strokes in page pixels, rect from the points, and finds brackets with their sign', () => {
    const strokes = shapes.map((points, index) => pageStrokeOf(recorded(index + 1, points), size)).filter((item): item is MarkStroke => !!item);
    expect(strokes).toHaveLength(shapes.length);
    expect(strokes[2].rect.left).toBeCloseTo(222, 0);
    expect(strokes[2].rect.bottom).toBeCloseTo(575, 0);
    expect(finishesBracketSign(strokes)).toBe(true);
  });

  it('a stroke without points is none', () => {
    expect(pageStrokeOf({...recorded(1, TALL_OPEN), points: null}, size)).toBeNull();
  });
});
