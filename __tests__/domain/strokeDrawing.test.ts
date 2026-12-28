import {MAX_SEGMENTS, strokeSegments} from '../../src/domain/strokeDrawing';

describe('strokeSegments', () => {
  it('fits a stroke into the box keeping its aspect, centred', () => {
    // A horizontal line 100 px long, drawn into a 220 x 120 box with 10 px padding.
    const segments = strokeSegments([[1000, 500, 1050, 500, 1100, 500]], {width: 220, height: 120}, 10);
    const total = segments.reduce((sum, segment) => sum + segment.length, 0);
    expect(total).toBeCloseTo(200);
    expect(segments[0].left).toBeCloseTo(10);
    expect(segments[0].top).toBeCloseTo(60);
    expect(segments[0].angle).toBeCloseTo(0);
  });

  it('draws a vertical stroke with a quarter turn', () => {
    const segments = strokeSegments([[0, 0, 0, 100]], {width: 100, height: 100}, 0);
    expect(segments).toHaveLength(1);
    expect(segments[0].angle).toBeCloseTo(Math.PI / 2);
  });

  it('draws a straight stroke with many points as one line, end to end', () => {
    const points: number[] = [];
    for (let x = 0; x <= 100; x += 0.5) {
      points.push(x, 0);
    }
    const segments = strokeSegments([points], {width: 100, height: 40}, 0);
    expect(segments).toHaveLength(1);
    expect(segments[0].length).toBeCloseTo(100);
  });

  it('keeps the shape of small letters in long handwriting', () => {
    // 100 letters "o", each a stroke of its own with 60 points, in 5 lines of 20.
    const radius = 10;
    const letters = Array.from({length: 100}, (_, at) => {
      const points: number[] = [];
      for (let i = 0; i < 60; i += 1) {
        const angle = (i / 59) * 2 * Math.PI;
        points.push((at % 20) * 40 + radius * Math.cos(angle), Math.floor(at / 20) * 60 + radius * Math.sin(angle));
      }
      return points;
    });
    const segments = strokeSegments(letters, {width: 780, height: 260}, 0);
    expect(segments.length).toBeLessThanOrEqual(MAX_SEGMENTS);
    // Every letter is still round: the drawn lines add up to nearly its outline.
    const total = segments.reduce((sum, segment) => sum + segment.length, 0);
    expect(total).toBeGreaterThan(100 * 2 * Math.PI * radius * 0.9);
  });

  it('keeps very long handwriting under the segment cap', () => {
    // 200 wavy strokes of 100 points each.
    const strokes = Array.from({length: 200}, (_, at) =>
      Array.from({length: 100}, (__, i) => [(at % 20) * 100 + i, Math.floor(at / 20) * 100 + 40 * Math.sin(i / 3)]).flat(),
    );
    const segments = strokeSegments(strokes, {width: 800, height: 400});
    expect(segments.length).toBeGreaterThan(0);
    expect(segments.length).toBeLessThanOrEqual(MAX_SEGMENTS);
  });

  it('returns nothing for empty strokes', () => {
    expect(strokeSegments([[], [5]], {width: 100, height: 100})).toEqual([]);
  });
});
