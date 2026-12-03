// Quiet pages (technical-design-review-speed.md §2): the rule, and why it is safe - with no textbox,
// passes 1 and 2 find no change and list nothing to decide, whatever the strokes are.
import {resolvePage} from '../../src/domain/marks/pass2';
import {strokesById, unclearItems} from '../../src/domain/marks/toDecide';
import {isQuietPage, quietSummary} from '../../src/domain/quietPage';
import type {PageElementData} from '../../src/domain/textboxModel';
import {arc, at, caret, circle, loop, page, slash, strike, swap, textbox as box, verticals, view} from '../marks/build';

function element(type: number, extra: Partial<PageElementData> = {}): PageElementData {
  return {uuid: `u${Math.random()}`, type, layerNum: 0, numInPage: 1, textBox: null, title: null, link: null, picture: null, geometry: null, ...extra};
}
const textbox = (text = 'Some words') =>
  element(500, {textBox: {textContentFull: text, textRect: {left: 0, top: 0, right: 500, bottom: 60}} as PageElementData['textBox']});
const stroke = (layerNum = 0) => element(0, {layerNum});
const line = () => element(700, {geometry: {type: 'straightLine', points: [{x: 0, y: 0}, {x: 100, y: 0}]}});
const tagged = (role: string) => element(0, {userData: `tbh:pe:pe-20261201-101010-123:${role}`});

describe('isQuietPage', () => {
  it('an empty page, textboxes only, or handwriting only are quiet', () => {
    expect(isQuietPage([], 0)).toBe(true);
    expect(isQuietPage([textbox(), textbox()], 0)).toBe(true);
    expect(isQuietPage([stroke(), stroke(), line()], 0)).toBe(true);
  });

  it('textboxes with strokes or a straight line on them are not quiet', () => {
    expect(isQuietPage([textbox(), stroke()], 0)).toBe(false);
    expect(isQuietPage([line(), textbox()], 0)).toBe(false);
  });

  it('an empty textbox, or strokes on another layer, do not count', () => {
    expect(isQuietPage([textbox(''), stroke()], 0)).toBe(true);
    expect(isQuietPage([textbox(), stroke(1)], 0)).toBe(true);
  });

  it('any pen-edit tag, or an active entry for the page, makes it not quiet', () => {
    expect(isQuietPage([tagged('snippet')], 0)).toBe(false);
    expect(isQuietPage([textbox(), tagged('stroke')], 0)).toBe(false);
    expect(isQuietPage([textbox()], 1)).toBe(false);
  });

  it('summarizes what the page had', () => {
    expect(quietSummary([textbox(), stroke(), line()])).toEqual({elements: 3, textboxes: 1, strokes: 2});
  });
});

describe('no textbox: nothing for the Review', () => {
  const y = 300;
  const drawings = {
    strike: [strike(100, 400, y)],
    'strike with a loop': [strike(100, 400, y), loop(420, y)],
    'exact delete': [strike(100, 400, y), verticals(100, 400, y)],
    slash: [slash(200, y, 60, 40)],
    caret: [caret('up', {x: 250, y})],
    'caret with a circle': [caret('up', {x: 250, y}), circle(250, y + 30, 8, '.')],
    'close up': [arc(200, 260, y + 20, 'down')],
    swap: [swap([100, 200], [220, 320], {xTop: y - 20, base: y + 20})],
  };

  it('control: the same strike over a textbox is a change', () => {
    const A = box('the big red car and more words here', {left: 100, top: 200, width: 1000});
    const mid = at(A, 0).mid;
    expect(resolvePage(page(strike(at(A, 8).x, at(A, 11).x, mid)), [view(A)]).marks).toHaveLength(1);
  });

  it.each(Object.entries(drawings))('%s: no change, nothing to decide', (_, drawn) => {
    const strokes = page(...drawn);
    const result = resolvePage(strokes, []);
    expect(result.marks).toEqual([]);
    expect(unclearItems(result.refused, strokesById(strokes), [])).toEqual([]);
  });
});
