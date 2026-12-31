/**
 * The text in the typing screen and the paragraphs it stands for (technical-design-typing-screen.md
 * §3.2). Enter starts a new paragraph, but a textbox can hold line breaks of its own (a list, a
 * poem): those are followed through every change of the text and stay breaks inside their paragraph.
 * Pure.
 */

export type TypedText = {
  text: string;
  /** Where the line breaks are that the paragraph had before typing. */
  kept: number[];
};

export function startTyped(text: string): TypedText {
  const clean = text.replace(/\r\n?/g, '\n').trim();
  return {text: clean, kept: [...clean.matchAll(/\n/g)].map(match => match.index as number)};
}

/** The text after a key, a deletion or a paste: one part of it is another, the rest is as it was. */
export function followTyped({text, kept}: TypedText, next: string): TypedText {
  if (kept.length === 0) {
    return {text: next, kept};
  }
  const most = Math.min(text.length, next.length);
  let start = 0;
  while (start < most && text[start] === next[start]) {
    start++;
  }
  let end = 0;
  while (end < most - start && text[text.length - 1 - end] === next[next.length - 1 - end]) {
    end++;
  }
  const shift = next.length - text.length;
  return {
    text: next,
    kept: kept.flatMap(at => (at < start ? [at] : at >= text.length - end ? [at + shift] : [])),
  };
}

/** The paragraphs typed; empty lines between them are left out. */
export function typedParagraphs({text, kept}: TypedText): string[] {
  const own = new Set(kept);
  const paragraphs: string[] = [];
  let from = 0;
  for (let at = 0; at <= text.length; at++) {
    if (at === text.length || (text[at] === '\n' && !own.has(at))) {
      paragraphs.push(text.slice(from, at).trim());
      from = at + 1;
    }
  }
  return paragraphs.filter(paragraph => paragraph.length > 0);
}
