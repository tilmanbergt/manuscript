import {MARK_HELP} from '../../src/domain/markHelp';
import {JOIN_NAME, MARK_NAME, changeLabel} from '../../src/domain/marks/markNames';
import type {MarkKind} from '../../src/domain/marks/reading';
import type {RecognizedEditOperation} from '../../src/domain/markerTypes';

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

const operation = (fields: Partial<RecognizedEditOperation>): RecognizedEditOperation =>
  ({kind: 'delete', targetTextboxUuid: 'a', ...fields}) as RecognizedEditOperation;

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
    expect(changeLabel(operation({kind: 'replace', penEditNumber: 2}))).toBe('Replace 2');
    expect(changeLabel(operation({kind: 'delete', letter: true}))).toBe('Delete letter');
    expect(changeLabel(operation({kind: 'replace', letter: true, penEditNumber: 3}))).toBe('Replace letter 3');
    expect(changeLabel(operation({kind: 'insert', penEditNumber: 4}))).toBe('Insert 4');
    expect(changeLabel(operation({kind: 'insert', targetTextboxUuid: 'new:1', penEditNumber: 5}))).toBe('New paragraph 5');
    expect(changeLabel(operation({kind: 'space'}))).toBe('Add space');
    expect(changeLabel(operation({kind: 'split'}))).toBe('Paragraph break');
    expect(changeLabel(operation({kind: 'closeUp', closeUp: {gapStart: 0, gapEnd: 1, punct: {from: 0, to: 1, text: ''}, removePunct: false, wrap: true}}))).toBe('Join lines');
    expect(changeLabel(operation({kind: 'join'}))).toBe('Join paragraphs');
    expect(changeLabel(operation({kind: 'punct'}))).toBe('Punctuation');
  });
});
