import {emrToPage, looksLikePenCoordinates, payloadItems, sameStroke} from '../../src/domain/penCoordinates';

describe('pen coordinates', () => {
  it('takes the elements of a pen-up payload, an array or one object', () => {
    expect(payloadItems([{uuid: 'a'}, 'x', null, [1]])).toEqual([{uuid: 'a'}]);
    expect(payloadItems({uuid: 'b'})).toEqual([{uuid: 'b'}]);
    expect(payloadItems(null)).toEqual([]);
  });

  it('turns pen coordinates into page pixels', () => {
    // Dash 1 of the device run: first point 4663 / 11414 lies at x 385, y 416 on the page.
    const [point] = emrToPage([{x: 4663, y: 11414}], 20967, 15725, {width: 1404, height: 1872});
    expect(Math.round(point.x)).toBe(385);
    expect(Math.round(point.y)).toBe(416);
    expect(looksLikePenCoordinates([{x: 4663, y: 11414}], {width: 1404, height: 1872})).toBe(true);
    expect(looksLikePenCoordinates([{x: 385, y: 416}], {width: 1404, height: 1872})).toBe(false);
  });

  it('knows the same stroke by its place, 3 px per edge', () => {
    const a = {left: 10, top: 10, right: 20, bottom: 40};
    expect(sameStroke(a, {left: 13, top: 7, right: 20, bottom: 43})).toBe(true);
    expect(sameStroke(a, {left: 14, top: 10, right: 20, bottom: 40})).toBe(false);
  });
});
