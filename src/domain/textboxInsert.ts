import {parseBlockTag} from './blockTag';
import {DEFAULT_FONT_SIZE, type Rect, type TextboxData} from './textboxModel';

/** A textbox to write new: its text, place, style, and the tag it carries. Pure. */

export type TextboxStyle = Omit<TextboxData, 'textRect' | 'textContentFull'>;

export type StyledTextboxInsert = {
  text: string;
  rect: Rect;
  /** Carried over when a tagged textbox is written anew (block tag: id, linked block, status). */
  userData?: string | null;
  style: TextboxStyle;
};

/** The style a new textbox copies from another, with NOTE's defaults for what that one doesn't set. */
export function textboxStyle(style: TextboxStyle): TextboxStyle {
  return {
    fontSize: style.fontSize || DEFAULT_FONT_SIZE,
    fontPath: style.fontPath || null,
    textAlign: style.textAlign ?? 0,
    textBold: style.textBold ?? 0,
    textItalics: style.textItalics ?? 0,
    textFrameWidthType: style.textFrameWidthType ?? 0,
    textFrameStyle: style.textFrameStyle ?? 0,
    textEditable: style.textEditable ?? 0,
  };
}

/**
 * The tag of a textbox joined from several, from its first one: it stays that block, with its status
 * and its place in a linked file. A protected block's placeholder and a file's divider don't pass
 * theirs on: the file is written without the text of such a textbox, so the text joined to it would
 * be missing there.
 */
export function joinedTag(firstUserData: string | null | undefined): string | null {
  const kind = parseBlockTag(firstUserData)?.k;
  return kind === 'x' || kind === 'f' ? null : firstUserData ?? null;
}
