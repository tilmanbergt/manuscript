import {followTyped, startTyped, typedParagraphs} from '../../src/domain/typedText';
import {firstTop, turnedTop} from '../../src/domain/typingSheet';
import {editInTheWay, startAt, startAtEnd, surroundingsOf, lastHeadingIn, lastSentenceOf} from '../../src/domain/typingStart';
import type {OutlineBlock} from '../../src/domain/outlineModel';

describe('typed text', () => {
  const type = (start: string, ...texts: string[]) => typedParagraphs(texts.reduce(followTyped, startTyped(start)));

  it('starts a new paragraph with every Enter and leaves empty lines out', () => {
    expect(type('One.', 'One. Two.', 'One. Two.\n', 'One. Two.\n\n## Three\nFour ')).toEqual(['One. Two.', '## Three', 'Four']);
    expect(type('', 'New.')).toEqual(['New.']);
    expect(type('Gone.', '')).toEqual([]);
  });

  it('keeps the line breaks the paragraph had, wherever the typing is', () => {
    const list = '- one\n- two\n- three';
    expect(type(list, `${list} more`)).toEqual([`${list} more`]);
    expect(type(list, `x${list}`)).toEqual([`x${list}`]);
    expect(type(list, `${list}\nAfter.`)).toEqual([list, 'After.']);
    expect(type(list, '- one\n- twice\n- three', '- one\n- twice\n\n- three')).toEqual(['- one\n- twice', '- three']);
    expect(type(list, '- one- two\n- three')).toEqual(['- one- two\n- three']);
    expect(type(list, '- one\n- two\n- three\nA\nB', '- one\n- two!\n- three\nA\nB')).toEqual(['- one\n- two!\n- three', 'A', 'B']);
  });

  it('knows no carriage returns', () => {
    expect(typedParagraphs(startTyped('a\r\nb '))).toEqual(['a\nb']);
  });
});

describe('the sheet', () => {
  it('opens with room to write under the cursor', () => {
    expect(firstTop(3, 30)).toBe(0);
    expect(firstTop(25, 30)).toBe(15);
  });
  it('stands still, turns once at its end, and comes back with the cursor', () => {
    expect(turnedTop(0, 29, 30)).toBe(0);
    expect(turnedTop(0, 30, 30)).toBe(27);
    expect(turnedTop(27, 31, 30)).toBe(27);
    expect(turnedTop(27, 26, 30)).toBe(11);
    expect(turnedTop(0, 1, 1)).toBe(1);
  });
});

const block = (key: string, page: number, kind: OutlineBlock['kind'], top: number, more: Partial<OutlineBlock> = {}): OutlineBlock =>
  ({key, page, kind, text: key, numInPage: top / 100, rect: {left: 100, right: 900, top, bottom: top + 60}, aside: false, placeholder: false, ...more}) as OutlineBlock;
const BLOCKS = [
  block('# A', 0, 'heading', 100),
  block('a1', 0, 'paragraph', 200),
  block('a2', 0, 'paragraph', 300),
  block('## B', 0, 'heading', 400),
  block('b1', 1, 'paragraph', 100),
  block('Set aside', 3, 'aside', 100, {aside: true}),
];

describe('where typing starts', () => {
  it('is in a paragraph, and after everything else', () => {
    expect(startAt(BLOCKS[1])?.kind).toBe('in');
    expect(startAt(BLOCKS[0])?.kind).toBe('after');
    expect(startAt({...BLOCKS[1], placeholder: true})?.kind).toBe('after');
    expect(startAt(BLOCKS[5])).toBeNull();
    expect(startAtEnd(BLOCKS, 0)).toEqual({kind: 'after', block: BLOCKS[3]});
    expect(startAtEnd(BLOCKS, 2)).toEqual({kind: 'page', page: 2});
    expect(startAtEnd(BLOCKS, 3)).toBeNull();
  });

  it('shows the section, the paragraphs before and what comes next', () => {
    expect(surroundingsOf(BLOCKS, {kind: 'in', block: BLOCKS[2]})).toEqual({section: '# A', before: 'a1', next: {page: 0, lines: ['## B', 'b1']}});
    expect(surroundingsOf(BLOCKS, {kind: 'after', block: BLOCKS[0]})).toEqual({section: '# A', before: null, next: {page: 0, lines: ['a1']}});
    expect(surroundingsOf(BLOCKS, {kind: 'after', block: BLOCKS[2]}).before).toBe('a2');
    expect(surroundingsOf(BLOCKS, {kind: 'page', page: 2})).toEqual({section: '## B', before: 'b1', next: null});
    expect(surroundingsOf([], {kind: 'page', page: 0})).toEqual({section: null, before: null, next: null});
  });

  it('shows only how the paragraph before ends', () => {
    expect(lastSentenceOf('One. Two is here! And that is “why.”')).toBe('… And that is “why.”');
    expect(lastSentenceOf('Only one sentence here.')).toBe('Only one sentence here.');
    expect(lastSentenceOf('- a list of things to do\n- its last line without an end')).toBe('… - its last line without an end');
  });

  it('finds the last heading typed', () => {
    expect(lastHeadingIn('a\n## B\nc')).toBe('## B');
    expect(lastHeadingIn('a')).toBeNull();
  });
});

describe('what typing waits for', () => {
  const page = (changes: object[], toDecide: object[] = []) =>
    ({changes, toDecide, pageText: {textboxes: BLOCKS.slice(0, 4).map(({numInPage, rect}) => ({numInPage, rect}))}}) as never;
  const at = {kind: 'in' as const, block: BLOCKS[2]};
  const edit = (numInPage: number, more = {}) => ({id: `op${numInPage}`, kind: 'delete', numInPage, ...more});

  it('is an edit on the paragraph or below it, not one above', () => {
    expect(editInTheWay(page([edit(2)]), at)).toBeNull();
    expect(editInTheWay(page([edit(3, {owner: {number: 4}})]), at)?.text).toBe('You can type here once edit 4 here is applied or dropped.');
    expect(editInTheWay(page([edit(2), edit(4)]), at)).toEqual({text: 'You can type here once the edit below it on the page is applied or dropped.', open: {kind: 'change', opId: 'op4'}, go: 'Go to the edit ›'});
  });

  it('is a new paragraph under it, not one above it', () => {
    expect(editInTheWay(page([edit(2, {kind: 'newParagraph'})]), at)).toBeNull();
    expect(editInTheWay(page([edit(0, {kind: 'newParagraph'})]), at)).toBeNull();
    expect(editInTheWay(page([edit(3, {kind: 'newParagraph'})]), at)).not.toBeNull();
  });

  it('is text to decide beside or below it, but no comment', () => {
    const item = (kind: string, top: number) => ({kind, key: 'k', summary: 'Text ?', rect: {left: 0, right: 9, top, bottom: top + 20}});
    expect(editInTheWay(page([], [item('noMark', 100)]), at)).toBeNull();
    expect(editInTheWay(page([], [item('noParagraph', 500)]), at)).toBeNull();
    expect(editInTheWay(page([], [item('noMark', 500)]), at)?.open).toEqual({kind: 'decide', key: 'k'});
  });
});
