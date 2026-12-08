import type {BlockTag} from '../../src/domain/blockTag';
import {fileHeadingText, headingLevel, relevel, type HeadingContext} from '../../src/domain/headingRule';

const marked: BlockTag = {v: 1, id: 'b-1', d: 1};
const linked: BlockTag = {v: 1, id: 'b-2', s: 's1', i: 3};
const context: HeadingContext = {defaultLevel: 2, recordLevel: tag => (tag.i === 3 ? 5 : null)};

describe('heading rule', () => {
  it.each([
    ['#s decide', {text: '### Methods', tag: marked, underTitle: true}, 3],
    ['the mark: the default level', {text: 'Methods', tag: marked}, 2],
    ['a record made before #s stayed (clamped to 3)', {text: 'Methods', tag: linked}, 3],
    ['under a NOTE title: the default level', {text: 'Methods', tag: null, underTitle: true}, 2],
    ['#tag is no heading', {text: '#tag', tag: null}, 0],
    ['anything else is a paragraph', {text: 'Methods', tag: null}, 0],
  ])('%s', (_, item, level) => {
    expect(headingLevel(item, context)).toBe(level);
  });

  it.each([
    ['¶ drops #s and the mark', '## Methods', 0, {text: 'Methods', marked: false}],
    ['a text with #s keeps the # form, even at the default level', '### Methods', 2, {text: '## Methods', marked: false}],
    ['without #s, the default level is the mark', 'Methods', 2, {text: 'Methods', marked: true}],
    ['without #s, another level writes #s', 'Methods', 1, {text: '# Methods', marked: false}],
  ] as const)('relevel: %s', (_, text, level, expected) => {
    expect(relevel(text, level, context)).toEqual(expected);
  });

  it('gives a heading without #s its #s in a file, and leaves the rest', () => {
    expect(fileHeadingText('Methods', 2)).toBe('## Methods');
    expect(fileHeadingText('# Methods', 2)).toBe('# Methods');
    expect(fileHeadingText('Methods', 0)).toBe('Methods');
  });
});
