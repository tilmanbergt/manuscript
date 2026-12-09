import {canDrawText, GLYPH_WIDTH, glyphPolygons, outAndBack} from '../../src/domain/digitGlyphs';

const box = {left: 100, top: 200, right: 140, bottom: 240};

describe('digit glyphs', () => {
  it('draws every digit, "?", "C" and the pin', () => {
    for (const text of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '?', 'C', '●', '12', '99']) {
      expect(canDrawText(text)).toBe(true);
    }
    expect(canDrawText('x')).toBe(false);
    expect(canDrawText('')).toBe(false);
  });

  it('draws each digit as one line, "?" as two', () => {
    for (const digit of '0123456789C') {
      expect(glyphPolygons(digit, box, 20)).toHaveLength(1);
    }
    expect(glyphPolygons('?', box, 20)).toHaveLength(2);
    // The pin: its outline from the tip round the head back to the tip, and the ring in its head.
    const [outline, ring] = glyphPolygons('●', box, 20);
    expect([outline[0], ring[0]]).toEqual([outline[outline.length - 1], ring[ring.length - 1]]);
    expect(outline[0].y).toBe(Math.max(...outline.map(point => point.y)));
    expect(glyphPolygons('12', box, 20)).toHaveLength(2);
  });

  it('turns an open line into a polygon that goes out and back', () => {
    const a = {x: 0, y: 0};
    const b = {x: 5, y: 0};
    const c = {x: 5, y: 5};
    expect(outAndBack([a, b, c])).toEqual([a, b, c, b, a]);
  });

  it('centres the glyphs in the box, at most maxHeight tall', () => {
    const points = glyphPolygons('4', box, 12).flat();
    const ys = points.map(point => point.y);
    const xs = points.map(point => point.x);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(12);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(214);
    expect(Math.max(...ys)).toBeLessThanOrEqual(226);
    const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    expect(Math.abs(middle - 120)).toBeLessThanOrEqual(1.5);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(Math.ceil(GLYPH_WIDTH * 12));
  });

  it('uses half the box height in a small box', () => {
    const points = glyphPolygons('1', {left: 0, top: 0, right: 20, bottom: 20}, 40).flat();
    const ys = points.map(point => point.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(10);
  });

  it('places two digits side by side, both inside the box', () => {
    const [first, second] = glyphPolygons('11', box, 16);
    expect(Math.max(...first.map(point => point.x))).toBeLessThan(Math.min(...second.map(point => point.x)));
    for (const point of [...first, ...second]) {
      expect(point.x).toBeGreaterThanOrEqual(box.left);
      expect(point.x).toBeLessThanOrEqual(box.right);
    }
  });
});
