import {styleForLevel, type TextboxImportStructureSettings} from './importSettings';
import type {SourceBlock} from './sourceBlocks';

export type TextboxImportBlockRole =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3';

export type TextboxImportBlock = {
  role: TextboxImportBlockRole;
  text: string;
  fontSize: number;
  bold: boolean;
  /** Linked import: the block of the file this textbox shows (technical-design-source-link.md §3). */
  sourceIndex?: number;
  /** Linked import: a protected block's placeholder, italic and framed. */
  placeholder?: boolean;
  /** Linked import of several files: which of them (0, 1, …) the block belongs to. */
  sourceFile?: number;
  /** Linked import: the divider with the file's name that starts the file on the note. */
  divider?: boolean;
};

export type TextboxImportBlockSummary = {
  blockCount: number;
  paragraphCount: number;
  headingCount: number;
  h1Count: number;
  h2Count: number;
  h3Count: number;
};

export function summarizeTextboxImportBlocks(
  blocks: TextboxImportBlock[],
): TextboxImportBlockSummary {
  const summary: TextboxImportBlockSummary = {
    blockCount: blocks.length,
    paragraphCount: 0,
    headingCount: 0,
    h1Count: 0,
    h2Count: 0,
    h3Count: 0,
  };

  blocks.forEach(block => {
    if (block.role === 'paragraph') {
      summary.paragraphCount += 1;
      return;
    }

    summary.headingCount += 1;

    if (block.role === 'heading1') {
      summary.h1Count += 1;
    } else if (block.role === 'heading2') {
      summary.h2Count += 1;
    } else if (block.role === 'heading3') {
      summary.h3Count += 1;
    }
  });

  return summary;
}

/**
 * The textboxes of an import, one per block of the file (`parseSourceBlocks`): headings always
 * recognized (levels 4–6 take the `###` style), lists and paragraphs in the paragraph style.
 *
 * Linked (technical-design-source-link.md §3): each textbox knows its block; a protected block
 * becomes its placeholder label in the paragraph size. With a `divider` name, a divider block in
 * the `#` style comes first (technical-design-linked-files.md §1.2); `sourceFile` says which file
 * of the import the blocks belong to.
 *
 * Plain (`plain`: the file's text, for an import that isn't linked): no block numbers and no
 * placeholders; a protected block comes in as an ordinary paragraph with its text as in the file.
 */
export function sourceImportBlocks(
  blocks: SourceBlock[],
  structure: TextboxImportStructureSettings,
  file?: {index: number; divider: string},
  plain?: {original: string},
): TextboxImportBlock[] {
  const of = file ? {sourceFile: file.index} : {};
  const divider: TextboxImportBlock[] = file
    ? [
        {
          role: 'heading1',
          text: file.divider,
          fontSize: styleForLevel(structure, 1).fontSize,
          bold: styleForLevel(structure, 1).bold,
          divider: true,
          ...of,
        },
      ]
    : [];
  const paragraph = styleForLevel(structure, 0);
  if (plain) {
    return blocks.map((block): TextboxImportBlock => {
      if (block.role === 'heading') {
        const level = Math.min(3, Math.max(1, block.level)) as 1 | 2 | 3;
        const style = styleForLevel(structure, level);
        return {role: `heading${level}` as TextboxImportBlockRole, text: block.text, fontSize: style.fontSize, bold: style.bold};
      }
      const text = block.role === 'protected' ? plainText(plain.original.slice(block.start, block.end)) : plainText(block.text);
      return {role: 'paragraph', text, fontSize: paragraph.fontSize, bold: paragraph.bold};
    });
  }
  return [
    ...divider,
    ...blocks.map((block): TextboxImportBlock => {
      if (block.role === 'heading') {
        const level = Math.min(3, Math.max(1, block.level)) as 1 | 2 | 3;
        const style = styleForLevel(structure, level);
        return {
          role: `heading${level}` as TextboxImportBlockRole,
          text: block.text,
          fontSize: style.fontSize,
          bold: style.bold,
          sourceIndex: block.index,
          ...of,
        };
      }
      return {
        role: 'paragraph',
        text: block.text,
        fontSize: styleForLevel(structure, 0).fontSize,
        bold: block.role === 'protected' ? false : styleForLevel(structure, 0).bold,
        sourceIndex: block.index,
        placeholder: block.role === 'protected' || undefined,
        ...of,
      };
    }),
  ];
}

/** A block's text for a textbox that isn't linked: `\n` line ends, no spaces at line ends. */
function plainText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '');
}
