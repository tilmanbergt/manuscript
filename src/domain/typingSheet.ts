/**
 * Which lines of the text the typing screen shows (technical-design-typing-screen.md §4.2). The text
 * stands still while the line with the cursor is in sight; when it leaves the sheet, the sheet turns
 * once, so e-ink doesn't redraw with every line. Everything counts in lines of one height. Pure.
 */

/** Lines of the old sheet kept on top of the new one. */
const KEPT_LINES = 3;

/** The first line shown when the screen opens: the cursor has at least a third of the sheet below it. */
export function firstTop(line: number, room: number): number {
  return line < Math.ceil((room * 2) / 3) ? 0 : line - Math.floor(room / 3);
}

/** The first line shown once the cursor is on `line`. */
export function turnedTop(top: number, line: number, room: number): number {
  if (line >= top + room) {
    return Math.max(0, line - Math.min(KEPT_LINES, room - 1));
  }
  return line < top ? Math.max(0, line - Math.floor(room / 2)) : top;
}
