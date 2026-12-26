/**
 * Whether a lasso for "Insertion or Replacement" holds more than the new words: a textbox, or the
 * mark drawn just before them. Such a lasso is not tagged: the mark would become part of the text,
 * and strokes that belong to a tagged text are never read as a mark afterwards. The card says what
 * to lasso instead.
 */
import {pointInRect, rectCenter} from '../domain/geometry';
import {markBeforeText} from '../domain/marks/pass1';
import type {MarkStroke} from '../domain/marks/markStroke';
import {isPenEditDecoration} from '../domain/penEditTags';
import {TEXT_TYPE_NORMAL} from '../domain/textboxModel';
import {readPageElements} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';

/** The lasso refused last because of a mark in it. */
let refused: string | null = null;

/**
 * True when the lasso starts with a mark that lies on a textbox. The page is read only when its
 * first strokes read as a mark at all. The same strokes lassoed again right after are taken as they
 * are: the user has seen the card and means all of them as text.
 */
export async function holdsItsMark(notePath: string, page: number, strokes: MarkStroke[]): Promise<boolean> {
  const mark = markBeforeText(strokes);
  if (!mark) {
    refused = null;
    return false;
  }
  const key = JSON.stringify([notePath, page, strokes.map(stroke => stroke.rect)]);
  if (key === refused) {
    refused = null;
    return false;
  }
  const elements = await readPageElements(notePath, page);
  try {
    const onTextbox = elements.some(element => {
      const rect = element.type === TEXT_TYPE_NORMAL && !isPenEditDecoration(element) ? element.textBox?.textRect : null;
      return !!rect && mark.rects.some(part => pointInRect(rectCenter(part), rect));
    });
    refused = onTextbox ? key : null;
    return onTextbox;
  } finally {
    await recycleElements(elements);
  }
}
