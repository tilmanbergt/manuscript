import {charX, lineChanges, sliceViewSegments, toLines, type LineMeasurement} from '../../../src/domain/pageView/pageViewLines';

/** A measurement with 10 px per character, one word per run of letters, lines at the given cuts. */
function measure(text: string, cuts: number[]): LineMeasurement {
  const bounds = [0, ...cuts, text.length];
  const lines = bounds.slice(0, -1).map((start, index) => ({
    start,
    end: bounds[index + 1],
    top: index * 40,
    bottom: index * 40 + 40,
    left: 0,
    right: (bounds[index + 1] - start) * 10,
  }));
  const words: LineMeasurement['words'] = [];
  const pattern = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const start = match.index;
    const end = start + match[0].length;
    const lineIndex = lines.findIndex(line => start >= line.start && start < line.end);
    const x = (start - lines[lineIndex].start) * 10;
    words.push({start, end, lineIndex, left: x, right: x + match[0].length * 10});
  }
  return {lines, words};
}

describe('sliceViewSegments', () => {
  it('keeps style and op of each piece', () => {
    expect(sliceViewSegments([{text: 'ab '}, {text: 'cd', style: 'inserted', op: 'o'}], 2, 4)).toEqual([
      {text: ' '},
      {text: 'c', style: 'inserted', op: 'o'},
    ]);
  });
});

describe('charX', () => {
  it('uses letter edges when there, else shares the word out', () => {
    const m = measure('hello world', []);
    expect(charX(m, 0, 8)).toBe(80);
    m.words[1].charEdges = [60, 61, 70, 75, 90, 110];
    expect(charX(m, 0, 8)).toBe(70);
  });
});

describe('toLines', () => {
  it('cuts an op across a line break into two spans', () => {
    const text = 'aa bbb ccc dd';
    const lines = toLines(
      {segments: [{text: 'aa '}, {text: 'bbb ccc', style: 'inserted', op: 'o1'}, {text: ' dd'}], gaps: []},
      measure(text, [7]),
    );
    expect(lines).toHaveLength(2);
    expect(lines[0].spans).toEqual([{opId: 'o1', left: 30, right: 60}]);
    expect(lines[1].spans).toEqual([{opId: 'o1', left: 0, right: 30}]);
    expect(lines[1].segments).toEqual([{text: 'ccc', style: 'inserted', op: 'o1'}, {text: ' dd'}]);
  });

  it('keeps two ops on one line apart', () => {
    const lines = toLines(
      {segments: [{text: 'x', style: 'inserted', op: 'a'}, {text: ' y '}, {text: 'z', style: 'inserted', op: 'b'}], gaps: []},
      measure('x y z', []),
    );
    expect(lines[0].spans.map(span => span.opId)).toEqual(['a', 'b']);
  });

  it('places gaps at a line start and at the text end', () => {
    const text = 'one two three';
    const lines = toLines(
      {segments: [{text}], gaps: [{opId: 'g1', index: 8}, {opId: 'g2', index: text.length}]},
      measure(text, [8]),
    );
    expect(lines[1].gaps).toEqual([
      {opId: 'g1', x: 0},
      {opId: 'g2', x: 50},
    ]);
  });
});

describe('lineChanges', () => {
  it('lists a line\'s changes left to right, each once, gaps among them', () => {
    const text = 'aa bb cc dd';
    const [line] = toLines(
      {
        segments: [{text: 'aa '}, {text: 'bb', style: 'inserted', op: 'o2'}, {text: ' cc '}, {text: 'dd', style: 'inserted', op: 'o2'}],
        gaps: [{opId: 'g1', index: 0}, {opId: 'g3', index: 6}],
      },
      measure(text, []),
    );
    expect(lineChanges(line)).toEqual(['g1', 'o2', 'g3']);
  });
});
