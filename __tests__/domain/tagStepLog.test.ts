import {lastLines, parseTagStepLines, tagStepLine} from '../../src/domain/tagStepLog';

describe('tag step log', () => {
  it('writes one JSON line per step', () => {
    const line = tagStepLine({at: '2026-12-03T13:00:00.000Z', action: 'tag', id: 'pe-1', step: 'insert', t: 120, data: {rings: 1}});
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual({at: '2026-12-03T13:00:00.000Z', action: 'tag', id: 'pe-1', step: 'insert', t: 120, data: {rings: 1}});
  });

  it('keeps the newest lines, without empty ones', () => {
    expect(lastLines('a\nb\n\nc\nd\n', 2)).toEqual(['c', 'd']);
    expect(lastLines('', 5)).toEqual([]);
    expect(lastLines('a\nb', 5)).toEqual(['a', 'b']);
  });

  it('reads the lines back, a broken one (cut by a crash) as its text', () => {
    const good = tagStepLine({at: 'x', action: 'note', id: 'pe-2', step: 'save', t: 5});
    expect(parseTagStepLines([good, '{"at":"x","act'])).toEqual([
      {at: 'x', action: 'note', id: 'pe-2', step: 'save', t: 5},
      {unreadable: '{"at":"x","act'},
    ]);
  });
});
