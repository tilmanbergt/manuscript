// A lasso that also holds the mark is refused once, with the page read only when needed (#9).
const mockElements = jest.fn();
jest.mock('../../src/supernote/noteElements', () => ({readPageElements: (...args: unknown[]) => mockElements(...args)}));
jest.mock('../../src/supernote/sdkElements', () => ({recycleElements: async () => undefined}));

import {holdsItsMark} from '../../src/actions/lassoCheck';
import type {MarkStroke} from '../../src/domain/marks/markStroke';
import {path, rectOf} from '../marks/build';

const stroke = (numInPage: number, corners: Array<[number, number]>): MarkStroke => {
  const points = path(corners);
  return {id: `s${numInPage}`, numInPage, rect: rectOf(points), points, straightLine: false};
};
const strike = stroke(1, [[300, 500], [520, 502]]);
const words = [stroke(2, [[600, 480], [640, 510], [660, 470], [700, 505]]), stroke(3, [[720, 480], [740, 508], [780, 478], [800, 505]])];
const textbox = (top: number, bottom: number) => ({type: 500, textBox: {textRect: {left: 100, top, right: 900, bottom}}, userData: null});

beforeEach(() => mockElements.mockReset());

describe('holdsItsMark', () => {
  it('does not read the page for plain words', async () => {
    await expect(holdsItsMark('/n.note', 0, words)).resolves.toBe(false);
    expect(mockElements).not.toHaveBeenCalled();
  });

  it('refuses a strike on a textbox once; the same strokes again are taken as text', async () => {
    mockElements.mockResolvedValue([textbox(450, 560)]);
    await expect(holdsItsMark('/n.note', 0, [strike, ...words])).resolves.toBe(true);
    await expect(holdsItsMark('/n.note', 0, [strike, ...words])).resolves.toBe(false);
    await expect(holdsItsMark('/n.note', 0, [strike, ...words])).resolves.toBe(true);
  });

  it('takes strokes that look like a mark but lie on no textbox', async () => {
    mockElements.mockResolvedValue([textbox(900, 960)]);
    await expect(holdsItsMark('/n.note', 1, [strike, ...words])).resolves.toBe(false);
  });
});
