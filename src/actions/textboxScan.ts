import type {ExportScope, NoteScan, ScanSummary, TextRole} from '../domain/exportClassification';
import type {ExportClassificationConfig} from '../domain/exportConfig';
import {scanOf} from '../domain/note/scan';
import {getSettings} from '../storage/settingsFile';
import {readNotePageCount} from '../supernote/noteElements';
import {readPages} from './note/noteReader';
import {heldNote} from './note/noteStore';

/**
 * The textbox scan behind "Export DOCX" and the Manuscript Outline: which pages to read, and every
 * textbox on them with its role and style, and our links, from the note in memory
 * (`note/noteReader.ts` reads the pages that aren't in it). The scan itself is `domain/note/scan.ts`.
 */

type ScanParams = {
  notePath: string;
  currentPage: number | null;
  totalPages?: number | null;
  scope: ExportScope;
  config: ExportClassificationConfig;
  pageRangeStart?: number | null;
  pageRangeEnd?: number | null;
};

async function resolvePagesToScan(params: ScanParams): Promise<number[]> {
  const {
    notePath,
    currentPage,
    scope,
    pageRangeStart,
    pageRangeEnd,
  } = params;

  let totalPages = params.totalPages ?? null;

  if (totalPages === null) {
    totalPages = await readNotePageCount(notePath);
  }

  if (totalPages <= 0) {
    throw new Error('The note does not contain any pages.');
  }

  if (scope === 'currentPage') {
    if (currentPage === null || currentPage < 0) {
      throw new Error('Could not determine the current page.');
    }

    return [currentPage];
  }

  if (scope === 'wholeNote') {
    return Array.from({length: totalPages}, (_, index) => index);
  }

  if (
    pageRangeStart === null ||
    pageRangeStart === undefined ||
    pageRangeEnd === null ||
    pageRangeEnd === undefined
  ) {
    throw new Error('Please enter both page range values.');
  }

  if (pageRangeStart < 1 || pageRangeEnd < 1) {
    throw new Error('Page ranges are 1-based and must be at least 1.');
  }

  if (pageRangeStart > pageRangeEnd) {
    throw new Error('The page range start cannot be greater than the end.');
  }

  if (pageRangeEnd > totalPages) {
    throw new Error(`The note only has ${totalPages} pages.`);
  }

  return Array.from(
    {length: pageRangeEnd - pageRangeStart + 1},
    (_, index) => pageRangeStart - 1 + index,
  );
}

export async function scanTextBoxes(params: ScanParams): Promise<ScanSummary> {
  const pages = await resolvePagesToScan(params);
  const headings = {defaultLevel: getSettings().outline.defaultHeadingLevel};
  const read = await readPages(params.notePath, pages);
  const {items, links} = scanOf([...read], params.config, headings);

  const counts: Record<TextRole, number> = {
    heading: 0,
    paragraph: 0,
    comment: 0,
    meta: 0,
    unknown: 0,
  };

  for (const item of items) {
    counts[item.role] += 1;
  }

  return {
    notePath: params.notePath,
    scope: params.scope,
    scannedPages: pages,
    items,
    links,
    counts,
  };
}

/** The scan of the note as last read, before its pages are checked; null unless every page was read. */
export function heldScan(notePath: string, pageCount: number): NoteScan | null {
  const pages = heldNote(notePath, pageCount);
  const settings = getSettings();
  return pages && scanOf([...pages.entries()], settings.export.rules, {defaultLevel: settings.outline.defaultHeadingLevel});
}
