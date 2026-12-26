import {
  fitHandwriting,
  offersLarger,
  PANEL_MIN_HEIGHT,
  panelFit,
  pixelsToDp,
  strokesNaturalSize,
} from '../../src/domain/handwritingFit';

describe('panelFit', () => {
  it('keeps the 80 dp strip for a short word, not offered larger', () => {
    const fit = panelFit({width: 120, height: 40}, 300, 600);
    expect(fit.height).toBe(PANEL_MIN_HEIGHT);
    expect(fit.width).toBe(300);
    expect(offersLarger(fit)).toBe(false);
  });

  it('grows a paragraph to its proportions at full panel width', () => {
    const fit = panelFit({width: 1200, height: 480}, 300, 600);
    expect(fit.height).toBe(120);
    expect(fit.scale).toBeCloseTo(0.25);
    expect(offersLarger(fit)).toBe(true);
  });

  it('caps a tall snippet at the max height', () => {
    const fit = panelFit({width: 600, height: 1200}, 300, 250);
    expect(fit.height).toBe(250);
    expect(fit.scale).toBeCloseTo(250 / 1200);
  });

  it('gives the 80 dp box without a known size', () => {
    expect(panelFit(null, 280, 600)).toEqual({
      width: 280,
      height: PANEL_MIN_HEIGHT,
      scale: 1,
    });
    expect(panelFit({width: 0, height: 0}, 280, 600).height).toBe(
      PANEL_MIN_HEIGHT,
    );
  });

  it('never goes below the strip even when the max height is smaller', () => {
    expect(panelFit({width: 100, height: 900}, 300, 40).height).toBe(
      PANEL_MIN_HEIGHT,
    );
  });
});

describe('fitHandwriting', () => {
  it('shows at most real size', () => {
    expect(
      fitHandwriting({width: 200, height: 60}, {width: 800, height: 600}),
    ).toEqual({width: 200, height: 60, scale: 1});
  });

  it('shrinks to the room left of the panel, keeping the proportions', () => {
    const fit = fitHandwriting(
      {width: 1000, height: 400},
      {width: 500, height: 600},
    );
    expect(fit.scale).toBeCloseTo(0.5);
    expect(fit.width).toBeCloseTo(500);
    expect(fit.height).toBeCloseTo(200);
  });

  it('shrinks to the height when that is tighter', () => {
    const fit = fitHandwriting(
      {width: 400, height: 1000},
      {width: 500, height: 500},
    );
    expect(fit.scale).toBeCloseTo(0.5);
    expect(fit.height).toBeCloseTo(500);
  });
});

describe('natural sizes', () => {
  it('turns pixels into dp by the pixel ratio', () => {
    expect(pixelsToDp({width: 600, height: 300}, 2)).toEqual({
      width: 300,
      height: 150,
    });
    expect(pixelsToDp({width: 600, height: 300}, 0)).toEqual({
      width: 600,
      height: 300,
    });
  });

  it('measures strokes with the drawing padding', () => {
    expect(strokesNaturalSize([], 1)).toBeNull();
    expect(strokesNaturalSize([[10, 10, 110, 50]], 1)).toEqual({
      width: 116,
      height: 56,
    });
    expect(
      strokesNaturalSize(
        [
          [0, 0, 100, 0],
          [50, 40, 60, 80],
        ],
        2,
      ),
    ).toEqual({width: 66, height: 56});
  });
});
