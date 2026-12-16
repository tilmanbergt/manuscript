/**
 * Where the page view puts the page, its signs and the panel (technical-design-page-workspace.md
 * §4.4): no page frame; the text starts a fixed distance from the left edge, and all signs sit in
 * one column right after the text's right edge, where the panel opens over them. The page is cut
 * to its text (white margins are not drawn) and scaled to fit the room left of the panel and the
 * room above what is reserved below the text. Pure; sizes in dp, page bounds in page pixels.
 */

export type Bounds = {left: number; top: number; right: number; bottom: number};

export const FRAME = {
  /** From the screen's left edge to the text (0.5 cm more than the first drafts). */
  textLeft: 72,
  /** Above the text. */
  textTop: 16,
  /** From the text's right edge to the first sign. */
  gap: 8,
  /** The panel is at least this share of the width. */
  panelShare: 0.3,
  /** One sign's size and the step to the next. */
  sign: 22,
  step: 26,
} as const;

export type PageFrame = {
  scale: number;
  /** Screen x of page x 0 and screen y of page y 0: screen = offset + page × scale. */
  offsetX: number;
  offsetY: number;
  /** The screen x of the sign column's first sign centre. */
  columnX: number;
  /** Where the panel starts and how wide it is. */
  panelX: number;
  panelWidth: number;
  /** The drawn text's bottom on the screen. */
  textBottom: number;
  /** The width the text wraps in. */
  textWidth: number;
};

/**
 * The frame of the text column (`flowLines.ts`): the text from the fixed left edge to where the
 * panel's share of the width begins, the sign column right after it. The text's bottom is known
 * once it is laid out.
 */
export function flowFrame(room: {width: number; height: number}): PageFrame {
  const textWidth = Math.max(100, Math.floor(room.width * (1 - FRAME.panelShare) - FRAME.textLeft - FRAME.gap - FRAME.sign));
  const textRight = FRAME.textLeft + textWidth;
  const panelX = Math.round(textRight + 2);
  return {
    scale: 1,
    offsetX: FRAME.textLeft,
    offsetY: FRAME.textTop,
    columnX: textRight + FRAME.gap + FRAME.sign / 2,
    panelX,
    panelWidth: room.width - panelX,
    textBottom: FRAME.textTop,
    textWidth,
  };
}

/**
 * `bounds`: the drawn paragraphs' extent on the page; `reserveBottom`: room kept below the text
 * (the To decide block).
 */
export function pageFrame(bounds: Bounds, room: {width: number; height: number}, reserveBottom = 0): PageFrame {
  const width = Math.max(1, bounds.right - bounds.left);
  const height = Math.max(1, bounds.bottom - bounds.top);
  const maxTextWidth = room.width * (1 - FRAME.panelShare) - FRAME.textLeft - 2;
  const scale = Math.max(0.05, Math.min(maxTextWidth / width, (room.height - FRAME.textTop - reserveBottom) / height));
  const textRight = FRAME.textLeft + width * scale;
  const panelX = Math.round(textRight + 2);
  return {
    scale,
    offsetX: FRAME.textLeft - bounds.left * scale,
    offsetY: FRAME.textTop - bounds.top * scale,
    columnX: textRight + FRAME.gap + FRAME.sign / 2,
    panelX,
    panelWidth: room.width - panelX,
    textBottom: FRAME.textTop + height * scale,
    textWidth: width * scale,
  };
}

/** A drawn line: its screen top and bottom and its changes left to right. */
export type FrameLine = {top: number; bottom: number; opIds: string[]};

/** A sign of the column: a change (key = op id), "+n" (key = the first hidden op id), "?" or a note. */
export type ColumnSign = {
  kind: 'change' | 'more' | 'decide' | 'comment' | 'image';
  key: string;
  /** For "+n": the changes it stands for. */
  opIds?: string[];
  x: number;
  y: number;
};

/**
 * The sign column: per line its changes (at most `max`, then "+n"), then the "?" and note signs
 * that sit beside that line; a "?" or note beside no line gets its own place at its y.
 */
export function columnSigns(
  lines: FrameLine[],
  others: Array<{kind: 'decide' | 'comment' | 'image'; key: string; y: number}>,
  columnX: number,
  max = 3,
): ColumnSign[] {
  type Row = {y: number; top: number; bottom: number; signs: Array<Omit<ColumnSign, 'x' | 'y'>>};
  const rowOf = (line: FrameLine): Row => ({y: (line.top + line.bottom) / 2, top: line.top, bottom: line.bottom, signs: []});
  const rows: Row[] = [];
  lines.filter(line => line.opIds.length > 0).forEach(line => {
    const {opIds} = line;
    const row = rowOf(line);
    rows.push(row);
    const shown = opIds.length > max ? opIds.slice(0, max) : opIds;
    shown.forEach(opId => row.signs.push({kind: 'change', key: opId}));
    if (opIds.length > max) {
      row.signs.push({kind: 'more', key: opIds[max], opIds: opIds.slice(max)});
    }
  });
  const lone: ColumnSign[] = [];
  others.forEach(other => {
    const row = rows.find(item => other.y >= item.top && other.y <= item.bottom);
    if (row) {
      row.signs.push({kind: other.kind, key: other.key});
      return;
    }
    const line = lines.find(item => other.y >= item.top && other.y <= item.bottom);
    if (line) {
      const added = rowOf(line);
      added.signs.push({kind: other.kind, key: other.key});
      rows.push(added);
      return;
    }
    const sameY = lone.filter(item => Math.abs(item.y - other.y) < FRAME.sign);
    lone.push({kind: other.kind, key: other.key, x: columnX + sameY.length * FRAME.step, y: other.y});
  });
  return [
    ...rows.flatMap(row => row.signs.map((sign, index) => ({...sign, x: columnX + index * FRAME.step, y: row.y}))),
    ...lone,
  ];
}

/** A tap on the text: the first change of the line under it (lines with changes only), of `only` when given. */
export function lineHit(lines: FrameLine[], y: number, only?: ReadonlySet<string>): string | null {
  const ids = (item: FrameLine) => (only ? item.opIds.filter(opId => only.has(opId)) : item.opIds);
  const line = lines.find(item => y >= item.top && y <= item.bottom && ids(item).length > 0);
  return line ? ids(line)[0] : null;
}
