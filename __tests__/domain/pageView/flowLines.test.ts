import {bodySizeOf, estimateFlowHeight, firstStep, fitStep, flowFontSize, flowRanges, FLOW, LINE_SHARE, rangeChanges} from '../../../src/domain/pageView/flowLines';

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

describe('size steps', () => {
  it('starts at the largest step whose estimate fits, else at the minimum', () => {
    expect(firstStep(scale => 500 * scale, 600)).toBe(0);
    expect(firstStep(scale => 1000 * scale * scale, 820)).toBe(1);
    expect(firstStep(scale => 2000 * scale, 600)).toBe(FLOW.steps.length - 1);
  });

  it('goes one step down when the measured flow is too high, and stops at the minimum', () => {
    expect(fitStep(700, 600, 0)).toBe(1);
    expect(fitStep(500, 600, 0)).toBe(0);
    expect(fitStep(900, 600, FLOW.steps.length - 1)).toBe(FLOW.steps.length - 1);
    expect(FLOW.steps[FLOW.steps.length - 1]).toBe(0.8);
  });
});

describe('estimateFlowHeight', () => {
  it('adds the estimated lines of each block and the gaps before them', () => {
    const one = estimateFlowHeight([{text: 'short', fontSize: 20, gapBefore: 0}], 400);
    expect(one).toBeCloseTo(20 * LINE_SHARE);
    const two = estimateFlowHeight(
      [
        {text: 'short', fontSize: 20, gapBefore: 0},
        {text: 'short', fontSize: 20, gapBefore: 12},
      ],
      400,
    );
    expect(two).toBeCloseTo(2 * 20 * LINE_SHARE + 12);
    expect(estimateFlowHeight([{text: 'word '.repeat(200), fontSize: 20, gapBefore: 0}], 400)).toBeGreaterThan(10 * 20);
  });
});
