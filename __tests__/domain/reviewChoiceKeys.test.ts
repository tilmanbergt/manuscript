import {choiceKeyOf, choiceKeys, choicesToRestore, type KeptChoice} from '../../src/domain/reviewChoiceKeys';
import type {OperationDraft} from '../../src/domain/markerTypes';

const draft = (id: string, extra: Partial<OperationDraft['operation']> = {}): OperationDraft =>
  ({
    operation: {id, kind: 'delete', targetTextboxNumInPage: 2, lineIndex: 1, textStart: 14, ...extra},
    range: {start: 14, end: 18},
  }) as unknown as OperationDraft;

describe('choiceKeys', () => {
  it('keys a plain mark by what it does, the same on every read; tagged text is left out', () => {
    const first = choiceKeys([{page: 3, drafts: [draft('uuid-a:tb'), draft('insert:pe', {penEditId: 'pe'})]}]);
    const again = choiceKeys([{page: 3, drafts: [draft('uuid-b:tb')]}]);
    expect([...first.values()]).toEqual([choiceKeyOf(3, draft('x').operation)]);
    expect(first.get('uuid-a:tb')).toBe(again.get('uuid-b:tb'));
    expect(first.has('insert:pe')).toBe(false);
  });
});

describe('choicesToRestore', () => {
  it('gives an operation read again its kept choices, unless it holds its own', () => {
    const keys = choiceKeys([{page: 0, drafts: [draft('new-id'), draft('other', {textStart: 30})]}]);
    const kept = new Map<string, KeptChoice>([
      [choiceKeyOf(0, draft('x').operation), {shift: [-1], row: {fixCase: true}}],
      [choiceKeyOf(0, draft('x', {textStart: 30}).operation), {shift: [2]}],
    ]);
    expect(choicesToRestore(keys, kept, {shifts: {other: [1]}, rows: {}})).toEqual([
      {operationId: 'new-id', choice: {shift: [-1], row: {fixCase: true}}},
    ]);
  });
});
