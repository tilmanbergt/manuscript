import {choiceKeyOf, choiceKeys, choicesToRestore, placeKeyOf, type KeptChoice} from '../../src/domain/reviewChoiceKeys';
import type {Change} from '../../src/domain/markerTypes';

const change = (id: string, extra: Partial<Change> = {}): Change => ({
  id,
  kind: 'delete',
  uuid: 'tb',
  numInPage: 2,
  lineIndex: 1,
  range: {kind: 'delete', start: 14, end: 18},
  strokes: [1],
  ...extra,
});
const at = (start: number) => ({range: {kind: 'delete' as const, start, end: start + 4}});

describe('choiceKeys', () => {
  it('keys a plain mark by what it does, the same on every read; tagged text is left out', () => {
    const first = choiceKeys([{page: 3, changes: [change('uuid-a:tb'), change('insert:pe', {owner: {penEditId: 'pe', number: 1}})]}]);
    const again = choiceKeys([{page: 3, changes: [change('uuid-b:tb')]}]);
    expect([...first.values()]).toEqual([choiceKeyOf(3, change('x'))]);
    expect(first.get('uuid-a:tb')).toBe(again.get('uuid-b:tb'));
    expect(first.has('insert:pe')).toBe(false);
  });
});

describe('choicesToRestore', () => {
  it('gives an operation read again its kept choices, unless it holds its own', () => {
    const keys = choiceKeys([{page: 0, changes: [change('new-id'), change('other', at(30))]}]);
    const kept = new Map<string, KeptChoice>([
      [choiceKeyOf(0, change('x')), {shift: [-1], row: {fixCase: true}}],
      [choiceKeyOf(0, change('x', at(30))), {shift: [2]}],
    ]);
    expect(choicesToRestore(keys, kept, {shifts: {other: [1]}, rows: {}})).toEqual([
      {operationId: 'new-id', choice: {shift: [-1], row: {fixCase: true}}},
    ]);
  });
});

describe('placeKeyOf', () => {
  it('keys tagged text by its pen edit and a plain mark like its other choices', () => {
    expect(placeKeyOf(2, change('insert:pe', {owner: {penEditId: 'pe', number: 1}}))).toBe('2|pen|pe');
    expect(placeKeyOf(2, change('a'))).toBe(choiceKeyOf(2, change('b')));
  });
});
