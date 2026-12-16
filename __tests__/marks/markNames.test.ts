import {MARK_HELP} from '../../src/domain/markHelp';
import {JOIN_NAME, MARK_NAME} from '../../src/domain/marks/markNames';
import {changeLabel} from '../../src/domain/marks/kinds';
import type {MarkKind} from '../../src/domain/marks/reading';
import type {Change} from '../../src/domain/markerTypes';

const KINDS: MarkKind[] = ['strike', 'strikeVerticals', 'replaceVerticals', 'replaceLoop', 'slash', 'caret', 'step', 'sideways', 'space', 'swap', 'closeUp', 'punct'];

/** The kinds of mark each help entry shows; its name starts with theirs. */
const SHOWN: Record<string, string> = {
  delete: MARK_NAME.strike,
  replace: MARK_NAME.replaceLoop,
  insert: MARK_NAME.caret,
  space: MARK_NAME.space,
  'delete-letters': MARK_NAME.strikeVerticals,
  slash: MARK_NAME.slash,
  punctuation: MARK_NAME.punct,
  'close-up': MARK_NAME.closeUp,
  'close-up-wrap': JOIN_NAME,
  swap: MARK_NAME.swap,
  'paragraph-step': MARK_NAME.step,
  'paragraph-sideways': MARK_NAME.sideways,
};

const change = (fields: Partial<Change> & {number?: number}): Change => {
  const {number, ...rest} = fields;
  return {kind: 'delete', uuid: 'a', ...(number !== undefined ? {owner: {penEditId: 'p', number}} : {}), ...rest} as Change;
};

describe('mark names', () => {
  it('names every kind of mark', () => {
    for (const kind of KINDS) {
      expect(MARK_NAME[kind]).toBeTruthy();
    }
  });

  it('starts each help name with the name of the mark it shows', () => {
    for (const entry of MARK_HELP) {
      if (entry.id in SHOWN) {
        expect(entry.name.startsWith(SHOWN[entry.id])).toBe(true);
      }
    }
  });

  it('labels changes with the same names', () => {
    expect(changeLabel(change({kind: 'replace', number: 2}))).toBe('Replace 2');
    expect(changeLabel(change({kind: 'delete', letter: true}))).toBe('Delete letter');
    expect(changeLabel(change({kind: 'replace', letter: true, number: 3}))).toBe('Replace letter 3');
    expect(changeLabel(change({kind: 'insert', number: 4}))).toBe('Insert 4');
    expect(changeLabel(change({kind: 'newParagraph', number: 5}))).toBe('New paragraph 5');
    expect(changeLabel(change({kind: 'space'}))).toBe('Add space');
    expect(changeLabel(change({kind: 'split'}))).toBe('Paragraph break');
    expect(changeLabel(change({kind: 'closeUp', closeUp: {gapStart: 0, gapEnd: 1, punct: {from: 0, to: 1, text: ''}, removePunct: false, wrap: true}}))).toBe('Join lines');
    expect(changeLabel(change({kind: 'join'}))).toBe('Join paragraphs');
    expect(changeLabel(change({kind: 'punct'}))).toBe('Punctuation');
  });
});
