import {bodySizeOf, flowFontSize, flowRanges, FLOW, rangeChanges} from '../../../src/domain/pageView/flowLines';

describe('flowRanges', () => {
  it('finds each reported line in the text, also when the layout drops the line break', () => {
    const text = 'Needs are\nalways abstract things';
    expect(flowRanges(['Needs are\n', 'always abstract ', 'things'], text)).toEqual([
      {start: 0, end: 10},
      {start: 10, end: 26},
      {start: 26, end: 32},
    ]);
    expect(flowRanges(['Needs are', 'always abstract', 'things'], text)).toEqual([
      {start: 0, end: 10},
      {start: 10, end: 26},
      {start: 26, end: 32},
    ]);
  });

  it('ends the last line at the text end', () => {
    expect(flowRanges(['abc'], 'abc  ')).toEqual([{start: 0, end: 5}]);
  });
});

describe('rangeChanges', () => {
  const paragraph = {
    segments: [{text: 'The '}, {text: 'slow', op: 'a'}, {text: ' fox jumps '}, {text: 'high', op: 'b'}],
    gaps: [{opId: 'g', index: 8}, {opId: 'end', index: 23}],
  };
  it('lists the changes on a line in text order, each once', () => {
    expect(rangeChanges(paragraph, {start: 0, end: 13}, false)).toEqual(['a', 'g']);
    expect(rangeChanges(paragraph, {start: 13, end: 23}, true)).toEqual(['b', 'end']);
  });

  it('does not count a change whose part on the line is only spaces', () => {
    const spaced = {segments: [{text: 'one'}, {text: ' ', op: 's'}, {text: 'two'}], gaps: []};
    expect(rangeChanges(spaced, {start: 0, end: 4}, false)).toEqual([]);
  });
});

describe('font sizes', () => {
  it('takes the size most of the text has as the body and keeps headings larger', () => {
    const paragraphs = [
      {fontSize: 48, heading: true, segments: [{text: 'Title'}]},
      {fontSize: 32, heading: false, segments: [{text: 'a long paragraph of text'}]},
      {fontSize: 28, heading: false, segments: [{text: 'short'}]},
    ];
    expect(bodySizeOf(paragraphs)).toBe(32);
    expect(flowFontSize(32, 32)).toBe(FLOW.body);
    expect(flowFontSize(48, 32)).toBe(FLOW.body * 1.5);
    expect(flowFontSize(200, 32)).toBe(FLOW.body * FLOW.maxRatio);
    expect(flowFontSize(32, 32, 0.5)).toBe(FLOW.body / 2);
  });
});
