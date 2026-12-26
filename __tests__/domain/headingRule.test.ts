import type {BlockTag} from '../../src/domain/blockTag';
import {headingLevel, writtenHeadingText, type HeadingContext} from '../../src/domain/headingRule';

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

  it("writes a heading without #s with its level's #s, and leaves the rest", () => {
    expect(writtenHeadingText('Methods', 2)).toBe('## Methods');
    expect(writtenHeadingText('# Methods', 2)).toBe('# Methods');
    expect(writtenHeadingText('Methods', 0)).toBe('Methods');
  });
});
