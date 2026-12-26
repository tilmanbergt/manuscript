/**
 * Recognized handwriting -> the text a pen edit puts into a textbox (technical-design-pen-edits.md
 * §3.8). The recognizer returns one line per handwritten line; those breaks follow the writing,
 * not paragraphs, so they become spaces.
 */
export function normalizeRecognizedText(raw: string): string {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0);
  let text = '';
  for (const line of lines) {
    if (text === '') {
      text = line;
    } else if (/\p{L}-$/u.test(text) && /^\p{Ll}/u.test(line)) {
      // A word split at the line end: "replace-" + "ment" -> "replacement".
      text = text.slice(0, -1) + line;
    } else {
      text = `${text} ${line}`;
    }
  }
  return spaceAfterPunctuation(text.replace(/[ \t]+/g, ' ').trim());
}

/**
 * A space after punctuation that touches the next word. Text read over several lines came back with a
 * line ending in `,` or `.` glued to the next line ("peter,who"), while the spaces within a line
 * were right. So `, ; : ! ?` before a letter get a space, and `.` gets one only between a
 * lowercase letter and a capitalized word ("ended.Then"): numbers ("3,5", "1.5", "10:30"),
 * abbreviations ("U.S.") and names ("Node.js", "example.com") have no such pair and stay as written.
 */
export function spaceAfterPunctuation(text: string): string {
  return text.replace(/([,;:!?])(?=\p{L})/gu, '$1 ').replace(/(\p{Ll})\.(?=\p{Lu}\p{Ll})/gu, '$1. ');
}
