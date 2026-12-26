// The page view's margin signs (src/domain/pageView/marginSigns.ts): the sign each change gets,
// at most three per line and "+n", the words underlined beside removed text, and the segments cut
// for those underlines.
import type {Change} from '../../../src/domain/markerTypes';
import {gapUnderlines, lineSigns, marginSignOf, signStrokes, underlineSegments, SIGN_UNITS, type SignShape} from '../../../src/domain/pageView/marginSigns';

describe('marginSignOf', () => {
  it("gives tagged text the pen edit's number, '?' without one, a dot for Insert right here", () => {
    const sign = (change: Partial<Change>) => marginSignOf(change as Change);
    expect(sign({kind: 'insert', owner: {penEditId: 'a', number: 3}})).toEqual({type: 'number', label: '3'});
    expect(sign({kind: 'replace', owner: {penEditId: 'a', number: null}})).toEqual({type: 'number', label: '?'});
    expect(sign({kind: 'newParagraph', owner: {penEditId: 'a', number: null, here: true}})).toEqual({type: 'number', label: '•'});
    expect(sign({kind: 'replace', owner: {penEditId: 'a', number: 5}, letter: true})).toEqual({type: 'number', label: '5'});
  });

  it('gives every other change the shape of its mark', () => {
    const shape = (kind: string, letter?: boolean) => marginSignOf({kind, letter} as Parameters<typeof marginSignOf>[0]);
    expect(shape('delete')).toEqual({type: 'shape', shape: 'strike'});
    expect(shape('delete', true)).toEqual({type: 'shape', shape: 'slash'});
    expect(shape('space')).toEqual({type: 'shape', shape: 'caretCross'});
    expect(shape('punct')).toEqual({type: 'shape', shape: 'caretDot'});
    expect(shape('closeUp')).toEqual({type: 'shape', shape: 'arc'});
    expect(shape('join')).toEqual({type: 'shape', shape: 'arcs'});
    expect(shape('swap')).toEqual({type: 'shape', shape: 'swap'});
    expect(shape('split')).toEqual({type: 'shape', shape: 'step'});
  });
});

describe('signStrokes', () => {
  it('draws every shape inside its square', () => {
    const shapes: SignShape[] = ['strike', 'slash', 'caretCross', 'caretDot', 'arc', 'arcs', 'swap', 'step'];
    shapes.forEach(shape => {
      const {lines, dots} = signStrokes(shape);
      expect(lines.length).toBeGreaterThan(0);
      [...lines.flat(), ...dots.flatMap(dot => [dot.x, dot.y])].forEach(value => {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(SIGN_UNITS);
      });
    });
  });
});

describe('lineSigns', () => {
  it('shows up to three changes, the rest behind "+n"', () => {
    expect(lineSigns(['a', 'b', 'c'])).toEqual({shown: ['a', 'b', 'c'], hidden: []});
    expect(lineSigns(['a', 'b', 'c', 'd', 'e'])).toEqual({shown: ['a', 'b', 'c'], hidden: ['d', 'e']});
  });
});

describe('gapUnderlines', () => {
  const text = 'the big red car';
  it('underlines the word on each side of the place', () => {
    expect(gapUnderlines(text, 8)).toEqual([
      {start: 4, end: 7},
      {start: 8, end: 11},
    ]);
    expect(gapUnderlines(text, 7)).toEqual([
      {start: 4, end: 7},
      {start: 8, end: 11},
    ]);
  });

  it('underlines one word for a place inside it, one at the text\'s ends', () => {
    expect(gapUnderlines(text, 9)).toEqual([{start: 8, end: 11}]);
    expect(gapUnderlines(text, 0)).toEqual([{start: 0, end: 3}]);
    expect(gapUnderlines(text, text.length)).toEqual([{start: 12, end: 15}]);
    expect(gapUnderlines('', 0)).toEqual([]);
  });
});

describe('underlineSegments', () => {
  it('cuts the segments at the ranges and marks the pieces inside', () => {
    const segments = [{text: 'the '}, {text: 'big', style: 'inserted' as const, op: 'x'}, {text: ' red car'}];
    expect(underlineSegments(segments, [{start: 4, end: 7}, {start: 8, end: 11}])).toEqual([
      {text: 'the '},
      {text: 'big', style: 'inserted', op: 'x', underline: true},
      {text: ' '},
      {text: 'red', underline: true},
      {text: ' car'},
    ]);
  });

  it("counts from the line's start", () => {
    expect(underlineSegments([{text: 'red car'}], [{start: 12, end: 15}], 8)).toEqual([{text: 'red '}, {text: 'car', underline: true}]);
  });

  it('leaves segments as they are without ranges', () => {
    const segments = [{text: 'abc'}];
    expect(underlineSegments(segments, [])).toBe(segments);
  });
});
