import {
  boundsOfFlat,
  boundsOfFlatLists,
  boundsOfPoints,
  horizontalOverlapRatio,
  intersectionRect,
  pointInRect,
  rectCenter,
  rectHeight,
  rectWidth,
  sortTextElementsByReadingOrder,
  unionRects,
} from '../../src/domain/geometry';

const rect = (left: number, top: number, right: number, bottom: number) => ({left, top, right, bottom});

describe('geometry', () => {
  it('measures and centers a rectangle', () => {
    expect(rectWidth(rect(10, 20, 110, 70))).toBe(100);
    expect(rectHeight(rect(10, 20, 110, 70))).toBe(50);
    expect(rectCenter(rect(10, 20, 110, 70))).toEqual({x: 60, y: 45});
  });

  it('finds the intersection, or null when the rectangles only touch', () => {
    expect(intersectionRect(rect(0, 0, 100, 100), rect(50, 60, 200, 200))).toEqual(rect(50, 60, 100, 100));
    expect(intersectionRect(rect(0, 0, 100, 100), rect(100, 0, 200, 100))).toBeNull();
  });

  it('relates the horizontal overlap to the narrower rectangle', () => {
    expect(horizontalOverlapRatio(rect(0, 0, 100, 10), rect(50, 0, 75, 10))).toBe(1);
    expect(horizontalOverlapRatio(rect(0, 0, 100, 10), rect(80, 0, 180, 10))).toBe(0.2);
  });

  it('counts points on the border as inside', () => {
    expect(pointInRect({x: 100, y: 50}, rect(0, 0, 100, 100))).toBe(true);
    expect(pointInRect({x: 101, y: 50}, rect(0, 0, 100, 100))).toBe(false);
  });

  it('sorts textboxes top to bottom, then left to right, ignoring 1 px differences', () => {
    const box = (name: string, left: number, top: number) => ({name, textBox: {textRect: rect(left, top, left + 50, top + 20)}});
    const sorted = sortTextElementsByReadingOrder([box('c', 0, 200), box('b', 300, 101), box('a', 10, 100)]);
    expect(sorted.map(item => item.name)).toEqual(['a', 'b', 'c']);
  });

  describe('bounds and unions', () => {
    it('gives null for nothing to bound', () => {
      expect(boundsOfPoints([])).toBeNull();
      expect(boundsOfFlat([])).toBeNull();
      expect(boundsOfFlat([5])).toBeNull();
      expect(boundsOfFlatLists([])).toBeNull();
      expect(boundsOfFlatLists([[], []])).toBeNull();
      expect(unionRects([])).toBeNull();
    });

    it('bounds one point as an empty rect at that point', () => {
      expect(boundsOfPoints([{x: 3, y: 4}])).toEqual(rect(3, 4, 3, 4));
      expect(boundsOfFlat([3, 4])).toEqual(rect(3, 4, 3, 4));
    });

    it('bounds points and flat lists the same way, ignoring an odd last value', () => {
      const points = [{x: 10, y: 50}, {x: -5, y: 20}, {x: 30, y: 40}];
      expect(boundsOfPoints(points)).toEqual(rect(-5, 20, 30, 50));
      expect(boundsOfFlat([10, 50, -5, 20, 30, 40, 999])).toEqual(rect(-5, 20, 30, 50));
      expect(boundsOfFlatLists([[10, 50], [], [-5, 20, 30, 40]])).toEqual(rect(-5, 20, 30, 50));
    });

    it('handles point lists too long for a spread', () => {
      const flat = Array.from({length: 400_000}, (_, index) => index % 1000);
      expect(boundsOfFlat(flat)).toEqual(rect(0, 1, 998, 999));
      expect(boundsOfPoints(Array.from({length: 200_000}, (_, index) => ({x: index, y: 5 - index})))).toEqual(rect(0, -199_994, 199_999, 5));
    });

    it('unites rects, touching ones included, and copies a single rect', () => {
      const single = rect(1, 2, 3, 4);
      expect(unionRects([single])).toEqual(single);
      expect(unionRects([single])).not.toBe(single);
      expect(unionRects([rect(0, 0, 10, 10), rect(10, 0, 20, 5)])).toEqual(rect(0, 0, 20, 10));
      expect(unionRects([rect(0, 0, 10, 10), rect(-5, 20, 0, 30), rect(2, 2, 3, 3)])).toEqual(rect(-5, 0, 10, 30));
    });
  });
});
