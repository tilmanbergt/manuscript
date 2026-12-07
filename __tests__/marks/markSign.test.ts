import type {MarkStroke, Point} from '../../src/domain/marks/markStroke';
import {markSign} from '../../src/domain/marks/markSign';
import {caretReading, loopReading, replaceVerticalsReading, slashReading, strikeReading, verticalsReading} from '../../src/domain/marks/pass1';
import {analyzeCaret} from '../../src/domain/marks/shapes/caret';
import {analyzeSlash} from '../../src/domain/marks/shapes/slash';

/** Points every 2 px along the corners. */
function along(corners: Array<[number, number]>): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < corners.length - 1; i += 1) {
    const [ax, ay] = corners[i];
    const [bx, by] = corners[i + 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 2));
    for (let step = 0; step < steps; step += 1) {
      points.push({x: ax + ((bx - ax) * step) / steps, y: ay + ((by - ay) * step) / steps});
    }
  }
  points.push({x: corners[corners.length - 1][0], y: corners[corners.length - 1][1]});
  return points;
}

function stroke(id: string, numInPage: number, corners: Array<[number, number]>): MarkStroke {
  const points = along(corners);
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  return {id, numInPage, points, straightLine: false, rect: {left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys)}};
}

const SIZE = 32;

describe('markSign', () => {
  it('puts a slash\'s ring with its centre at the slash\'s top, just right of it', () => {
    // A slash leaning right: bottom (230, 140), top (250, 90).
    const s = stroke('s', 1, [[230, 140], [250, 90]]);
    const shape = analyzeSlash(s.points as Point[]);
    expect(shape).not.toBeNull();
    const sign = markSign(slashReading(s, shape!, null), SIZE, 1404);
    const top = shape!.top;
    expect(sign.ring).not.toBeNull();
    expect((sign.ring!.top + sign.ring!.bottom) / 2).toBeCloseTo(top.y, 0);
    // Clear of the slash at its top: left edge 4 px right of it.
    expect(sign.ring!.left).toBe(Math.round(top.x + 4));
    expect(sign.numberIn).toEqual(sign.ring);
  });

  it('mirrors the ring left of the mark at the page\'s right edge', () => {
    const s = stroke('s', 1, [[1380, 140], [1400, 90]]);
    const shape = analyzeSlash(s.points as Point[]);
    const sign = markSign(slashReading(s, shape!, null), SIZE, 1404);
    // Left of the slash's span over the ring's height (x 1393.6–1400 near its top), 4 px clear.
    expect(sign.ring!.right).toBeLessThanOrEqual(1390);
    expect(sign.ring!.right).toBeGreaterThan(1380);
  });

  it('puts the number into the user\'s circle or the strike\'s loop, without a ring', () => {
    const s = stroke('s', 1, [[230, 140], [250, 90]]);
    const circle = stroke('c', 2, [[270, 90], [284, 76], [298, 90], [284, 104], [270, 90]]);
    const withCircle = markSign(slashReading(s, analyzeSlash(s.points as Point[])!, circle), SIZE, 1404);
    expect(withCircle).toEqual({ring: null, numberIn: circle.rect});
    const strike = stroke('k', 1, [[300, 500], [520, 502]]);
    const loop = stroke('l', 2, [[530, 495], [545, 480], [560, 495], [545, 510], [530, 495]]);
    expect(markSign(loopReading(strike, loop), SIZE, 1404)).toEqual({ring: null, numberIn: loop.rect});
  });

  it('puts the ring of a strike with verticals at the right vertical\'s top, just right of it', () => {
    const strike = stroke('k', 1, [[300, 500], [520, 502]]);
    const left = stroke('v1', 2, [[302, 480], [303, 522]]);
    const right = stroke('v2', 3, [[516, 480], [518, 522]]);
    const sign = markSign(verticalsReading(strike, [left, right]), SIZE, 1404);
    expect(sign.ring).toEqual({left: 522, top: 464, right: 554, bottom: 496});
  });

  it('puts a plain strike\'s ring ¾ of a ring above it, right of its end', () => {
    const strike = stroke('k', 1, [[300, 500], [520, 502]]);
    const sign = markSign(strikeReading(strike), SIZE, 1404);
    // Middle height 501: the ring's centre 24 px above, its left edge 4 px after the end.
    expect(sign.ring).toEqual({left: 524, top: 461, right: 556, bottom: 493});
  });

  it('rings a strike with verticals that takes text without the user\'s circle', () => {
    const strike = stroke('k', 1, [[300, 500], [520, 502]]);
    const left = stroke('v1', 2, [[302, 480], [303, 522]]);
    const right = stroke('v2', 3, [[516, 480], [518, 522]]);
    expect(markSign(replaceVerticalsReading(strike, [left, right], null), SIZE, 1404).ring).toEqual({left: 522, top: 464, right: 554, bottom: 496});
  });

  it('rings a caret\'s number in the middle of its opening', () => {
    const v = stroke('v', 1, [[100, 100], [120, 140], [140, 100]]);
    const shape = analyzeCaret(v.points as Point[]);
    expect(shape).not.toBeNull();
    const sign = markSign(caretReading([v], shape!), SIZE, 1404);
    const [a, b] = shape!.ends;
    expect(sign.ring).not.toBeNull();
    expect((sign.ring!.left + sign.ring!.right) / 2).toBeCloseTo((a.x + b.x) / 2, 0);
    expect((sign.ring!.top + sign.ring!.bottom) / 2).toBeCloseTo((a.y + b.y) / 2, 0);
  });
});
