/**
 * The tagging step log (technical-design-mark-number-circles.md §10): one line per step of the lasso
 * actions that write onto the page (Insertion or Replacement, Select mark, Comment or Image), each
 * written to a file in the plugin folder **before** the call to NOTE it names. When NOTE crashes
 * inside a call, the last line says which one. No words of the note: ids, kinds, counts,
 * coordinates and times only. Pure: the line format and how the file is kept small.
 */

export type TagAction = 'tag' | 'selectMark' | 'note' | 'tagLater' | 'bracket';

export type TagStepLine = {
  /** ISO time. */
  at: string;
  action: TagAction;
  /** The pen-edit id the action works on. */
  id: string;
  step: string;
  /** Milliseconds since the action started. */
  t: number;
  data?: Record<string, unknown>;
};

/** The file is cut back to this many lines when it grows past `TAG_LOG_MAX_BYTES`. */
export const TAG_LOG_KEEP_LINES = 400;
export const TAG_LOG_MAX_BYTES = 120_000;
/** Lines a diagnostic export takes from the end of the file. */
export const TAG_LOG_REPORT_LINES = 300;

export function tagStepLine(line: TagStepLine): string {
  return JSON.stringify(line);
}

/** The newest `keep` lines of the file's text (whole lines; empty ones dropped). */
export function lastLines(text: string, keep: number): string[] {
  const lines = text.split('\n').filter(line => line.trim().length > 0);
  return lines.slice(Math.max(0, lines.length - keep));
}

/** The lines as entries; a line that doesn't parse is kept as its text. */
export function parseTagStepLines(lines: string[]): Array<TagStepLine | {unreadable: string}> {
  return lines.map(line => {
    try {
      return JSON.parse(line) as TagStepLine;
    } catch {
      return {unreadable: line.slice(0, 200)};
    }
  });
}
