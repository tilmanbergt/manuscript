import type {Rect} from './textboxModel';
import {rectHeight, rectWidth} from './geometry';
import {stackBoxes, type StackBox} from './blockStacking';
import type {TextboxImportBlock} from './importParsing';
import {
  DEFAULT_TEXTBOX_MIN_HEIGHT,
  estimateHeightForRect,
  type MeasureTextboxHeight,
  rectWithTopAndHeight,
} from './paginationCore';
import {indentAfterBreak, sentenceUnits, wordUnits, type CutUnit} from './textWhitespace';

export type TextboxBlockPageChunk = {
  text: string;
  rect: Rect;
  fontSize: number;
  fontPath?: string;
  bold?: boolean;
  /** Linked import: the file's block and, for a block cut to fit the pages, the piece (0, 1, …). */
  sourceIndex?: number;
  piece?: number;
  placeholder?: boolean;
  /** Linked import of several files (technical-design-linked-files.md §2.2). */
  sourceFile?: number;
  divider?: boolean;
};

export type TextboxBlockPage = {
  chunks: TextboxBlockPageChunk[];
};

export type TextboxBlockPaginationOptions = {
  blocks: TextboxImportBlock[];
  maxRect: Rect;
  fontPath?: string;
  minHeight?: number;
  blockGap?: number;
  /** Space above a heading; the block gap when not given. */
  headingGap?: number;
  /** Whether a block starts a new page (technical-design-settings-layout-files.md §1). */
  breakBefore?: (block: TextboxImportBlock) => boolean;
  addExplicitEmptyLineHeight?: boolean;
  measureHeight: MeasureTextboxHeight;
};

const DEFAULT_BLOCK_GAP = 18;

async function heightForText(params: {
  text: string;
  maxRect: Rect;
  fontSize: number;
  fontPath?: string;
  minHeight: number;
  addExplicitEmptyLineHeight?: boolean;
  measureHeight: MeasureTextboxHeight;
}): Promise<number> {
  return estimateHeightForRect({
    text: params.text,
    rect: params.maxRect,
    fontSize: params.fontSize,
    fontPath: params.fontPath,
    minHeight: params.minHeight,
    addExplicitEmptyLineHeight: params.addExplicitEmptyLineHeight,
    measureHeight: params.measureHeight,
  });
}

async function fitsEmptyPage(params: {
  text: string;
  maxRect: Rect;
  fontSize: number;
  fontPath?: string;
  minHeight: number;
  addExplicitEmptyLineHeight?: boolean;
  measureHeight: MeasureTextboxHeight;
}): Promise<boolean> {
  const height = await heightForText(params);
  return height <= rectHeight(params.maxRect);
}

/**
 * A text too tall for the area, cut into pieces that each fit it: at line breaks and sentence ends,
 * else between words. Inside a piece the text keeps its own whitespace, line breaks included, so a
 * list stays a list on the page; a piece after a cut at a line break starts with that line's
 * indentation (`textWhitespace.ts`).
 */
export async function splitIntoPageFittingPieces(params: {
  text: string;
  maxRect: Rect;
  fontSize: number;
  fontPath?: string;
  minHeight: number;
  addExplicitEmptyLineHeight?: boolean;
  measureHeight: MeasureTextboxHeight;
}): Promise<string[]> {
  const pieces: string[] = [];
  let buffer = '';

  const tryFits = (text: string) =>
    fitsEmptyPage({
      text,
      maxRect: params.maxRect,
      fontSize: params.fontSize,
      fontPath: params.fontPath,
      minHeight: params.minHeight,
      addExplicitEmptyLineHeight: params.addExplicitEmptyLineHeight,
      measureHeight: params.measureHeight,
    });
  // A unit as the first text of a piece: no whitespace before it, but a line's indentation.
  const opening = (unit: CutUnit) => `${indentAfterBreak(unit.before)}${unit.text}`;

  for (const unit of sentenceUnits(params.text)) {
    const candidate = buffer ? `${buffer}${unit.before}${unit.text}` : opening(unit);

    if (await tryFits(candidate)) {
      buffer = candidate;
      continue;
    }

    if (buffer) {
      pieces.push(buffer);
      buffer = '';
    }

    if (await tryFits(opening(unit))) {
      buffer = opening(unit);
      continue;
    }

    let wordBuffer = indentAfterBreak(unit.before);

    for (const word of wordUnits(unit.text)) {
      const wordCandidate = wordBuffer.trim() ? `${wordBuffer}${word.before}${word.text}` : `${wordBuffer}${word.text}`;

      if (await tryFits(wordCandidate)) {
        wordBuffer = wordCandidate;
        continue;
      }

      if (wordBuffer.trim()) {
        pieces.push(wordBuffer);
      }

      wordBuffer = word.text;
    }

    if (wordBuffer.trim()) {
      buffer = wordBuffer;
    }
  }

  if (buffer) {
    pieces.push(buffer);
  }

  return pieces;
}

/**
 * The import's blocks on pages (technical-design-fonts-layout.md §3.1): each block measured in its
 * size, one taller than the area cut into pieces that fit, then all stacked with the shared rule of
 * `blockStacking.ts` — the layout's gap between blocks, the heading gap above a heading, a block set
 * to break on a new page, and a heading never alone at a page's end. Only a block's first piece can
 * be a heading or start a page.
 */
export async function paginateTextboxBlocksIntoPages(
  options: TextboxBlockPaginationOptions,
): Promise<TextboxBlockPage[]> {
  const maxHeight = rectHeight(options.maxRect);
  const maxWidth = rectWidth(options.maxRect);
  const minHeight = options.minHeight ?? DEFAULT_TEXTBOX_MIN_HEIGHT;
  const blockGap = options.blockGap ?? DEFAULT_BLOCK_GAP;
  const headingGap = options.headingGap ?? blockGap;

  if (maxWidth <= 0 || maxHeight <= 0) {
    throw new Error('Block pagination received an unusable rectangle.');
  }

  const measure = (text: string, fontSize: number) =>
    heightForText({
      text,
      maxRect: options.maxRect,
      fontSize,
      fontPath: options.fontPath,
      minHeight,
      addExplicitEmptyLineHeight: options.addExplicitEmptyLineHeight,
      measureHeight: options.measureHeight,
    });

  const chunks: Array<Omit<TextboxBlockPageChunk, 'rect'> & {height: number}> = [];
  const boxes: StackBox[] = [];
  for (const block of options.blocks) {
    const blockHeight = await measure(block.text, block.fontSize);
    const texts =
      blockHeight <= maxHeight
        ? [block.text]
        : await splitIntoPageFittingPieces({
            text: block.text,
            maxRect: options.maxRect,
            fontSize: block.fontSize,
            fontPath: options.fontPath,
            minHeight,
            addExplicitEmptyLineHeight: options.addExplicitEmptyLineHeight,
            measureHeight: options.measureHeight,
          });
    const heading = block.role !== 'paragraph';
    for (const [piece, text] of texts.entries()) {
      const height = Math.min(texts.length === 1 ? blockHeight : await measure(text, block.fontSize), maxHeight);
      const first = piece === 0;
      boxes.push({
        id: String(chunks.length),
        height,
        gap: first && heading ? headingGap : blockGap,
        heading: first && heading,
        startsPage: first && Boolean(options.breakBefore?.(block)),
      });
      chunks.push({
        text,
        height,
        fontSize: block.fontSize,
        fontPath: options.fontPath,
        bold: block.bold,
        ...(block.sourceIndex !== undefined ? {sourceIndex: block.sourceIndex, piece} : {}),
        ...(block.placeholder ? {placeholder: true} : {}),
        ...(block.sourceFile !== undefined ? {sourceFile: block.sourceFile} : {}),
        ...(block.divider ? {divider: true} : {}),
      });
    }
  }

  const {places} = stackBoxes(boxes, {top: options.maxRect.top, bottom: options.maxRect.bottom}, 0);
  const pages: TextboxBlockPage[] = [];
  chunks.forEach(({height, ...chunk}, index) => {
    const {page, top} = places.get(String(index)) as {page: number; top: number};
    while (pages.length <= page) {
      pages.push({chunks: []});
    }
    pages[page].chunks.push({...chunk, rect: rectWithTopAndHeight(options.maxRect, top, height)});
  });
  return pages;
}
