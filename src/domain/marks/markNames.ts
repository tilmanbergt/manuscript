import type {RecognizedEditOperation} from '../markerTypes';
import type {MarkKind} from './reading';

/**
 * One name per mark (technical-design-code-consolidation.md §4.3): the help, To decide and the
 * review call a mark the same. The help's names start with these; a test checks it. Pure.
 */

export const MARK_NAME: Record<MarkKind, string> = {
  strike: 'Delete',
  strikeVerticals: 'Delete exactly',
  replaceVerticals: 'Replace exactly',
  replaceLoop: 'Replace',
  slash: 'One letter',
  caret: 'Insert',
  step: 'Paragraph break',
  sideways: 'Paragraph break',
  space: 'Add space',
  swap: 'Swap',
  closeUp: 'Close up',
  punct: 'Punctuation',
};

/** Two arcs: the end of one paragraph or line joined to the start of the next. */
export const JOIN_NAME = 'Join';
/** Tagged handwriting with no mark found for it. */
export const NO_MARK_NAME = 'Text without a mark';
/** Strokes over the text that read as no mark. */
export const UNCLEAR_NAME = 'Unclear strokes';

const numbered = (label: string, number: number | null | undefined) =>
  typeof number === 'number' ? `${label} ${number}` : label;

/** How the review's list names one change. */
export function changeLabel(operation: RecognizedEditOperation): string {
  const number = operation.penEditNumber;
  switch (operation.kind) {
    case 'insert':
      return numbered(operation.targetTextboxUuid.startsWith('new:') ? 'New paragraph' : MARK_NAME.caret, number);
    case 'split':
      return MARK_NAME.step;
    case 'space':
      return MARK_NAME.space;
    case 'swap':
      return MARK_NAME.swap;
    case 'closeUp':
      return operation.closeUp?.wrap ? `${JOIN_NAME} lines` : MARK_NAME.closeUp;
    case 'join':
      return `${JOIN_NAME} paragraphs`;
    case 'punct':
      return operation.punct?.char ? `Insert "${operation.punct.char}"` : MARK_NAME.punct;
    case 'replace':
      return numbered(operation.letter ? 'Replace letter' : 'Replace', number);
    default:
      return operation.letter ? 'Delete letter' : 'Delete';
  }
}
