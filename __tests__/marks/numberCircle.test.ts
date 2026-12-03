import type {MarkStroke} from '../../src/domain/marks/markStroke';
import {isNumberCircleShape, numberCircleAfter} from '../../src/domain/marks/shapes/numberCircle';

const stroke = (id: string, numInPage: number, rect: {left: number; top: number; right: number; bottom: number}, straightLine = false): MarkStroke => ({
  id,
  numInPage,
  rect,
  points: null,
  straightLine,
});

/** A slash's rect: x 240–246, y 88–116. */
const slash = stroke('s', 12, {left: 240, top: 88, right: 246, bottom: 116});
const circleAt = (numInPage: number, cx: number, cy: number, r = 14) => stroke('c', numInPage, {left: cx - r, top: cy - r, right: cx + r, bottom: cy + r});

describe('isNumberCircleShape', () => {
  it('takes a roundish stroke of a loop\'s size', () => {
    expect(isNumberCircleShape(circleAt(1, 100, 100))).toBe(true);
    expect(isNumberCircleShape(stroke('o', 1, {left: 0, top: 0, right: 40, bottom: 20}))).toBe(true);
  });
  it('takes no straight line, nothing too small, too big or too flat', () => {
    expect(isNumberCircleShape(stroke('l', 1, {left: 0, top: 0, right: 30, bottom: 30}, true))).toBe(false);
    expect(isNumberCircleShape(circleAt(1, 100, 100, 6))).toBe(false);
    expect(isNumberCircleShape(circleAt(1, 100, 100, 60))).toBe(false);
    expect(isNumberCircleShape(stroke('f', 1, {left: 0, top: 0, right: 80, bottom: 10}))).toBe(false);
  });
});

describe('numberCircleAfter', () => {
  it('takes the next stroke when it is a circle near the mark, on any side', () => {
    for (const [cx, cy] of [
      [243, 66],
      [270, 102],
      [216, 102],
      [243, 140],
    ]) {
      expect(numberCircleAfter([slash], [slash, circleAt(13, cx, cy)])?.id).toBe('c');
    }
  });
  it('reaches as far as the circle\'s size, at least 24 px', () => {
    // A 28 px circle: 28 px away is near, 30 px is not.
    expect(numberCircleAfter([slash], [circleAt(13, 246 + 28 + 14, 102)])).not.toBeNull();
    expect(numberCircleAfter([slash], [circleAt(13, 246 + 30 + 14, 102)])).toBeNull();
  });
  it('takes only the next stroke, never one written before the mark', () => {
    expect(numberCircleAfter([slash], [circleAt(11, 270, 102)])).toBeNull();
    expect(numberCircleAfter([slash], [stroke('x', 13, {left: 600, top: 300, right: 640, bottom: 302}), circleAt(14, 270, 102)])).toBeNull();
  });
  it('measures from all the mark\'s strokes and after the newest of them', () => {
    const strike = stroke('k', 7, {left: 300, top: 499, right: 520, bottom: 503});
    const right = stroke('v2', 9, {left: 516, top: 480, right: 518, bottom: 522});
    const left = stroke('v1', 8, {left: 302, top: 480, right: 304, bottom: 522});
    expect(numberCircleAfter([strike, left, right], [circleAt(10, 517, 550)])?.id).toBe('c');
    expect(numberCircleAfter([strike, left, right], [circleAt(9, 517, 550)])).toBeNull();
  });
});
