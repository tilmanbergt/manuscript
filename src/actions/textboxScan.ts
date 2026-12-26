import type {Element} from 'sn-plugin-lib';
import {parseBlockTag} from '../domain/blockTag';
import {
  buildStyleSignature,
  classifyTextRole,
  compareByReadingOrder,
  type ExportScope,
  type ScanSummary,
  type ScannedLink,
  type ScannedTextBox,
  type TextRole,
} from '../domain/exportClassification';
import type {ExportClassificationConfig} from '../domain/exportConfig';
import {isPenEditNumberElement} from '../domain/textboxEditPlan';
import type {PageElementData, Rect} from '../domain/textboxModel';
import {headingLevel, type HeadingContext} from '../domain/headingRule';
import {covers, titleRect} from '../domain/noteTitlesPlan';
import {isOwnLink} from '../domain/thinkingLinks';
import {getSettings} from '../storage/settingsFile';
import {readNotePageCount, readPageElements} from '../supernote/noteElements';
import {readTitleRects} from '../supernote/noteTitles';
import {recycleElements} from '../supernote/sdkElements';
import {timed} from '../utils/perf';

/**
 * The textbox scan behind "Export DOCX" and the Manuscript Outline: which pages to read, and every
 * textbox on them with its role and style, and our links. Reads the note only; the classification is in
 * `src/domain/exportClassification.ts`.
 */

type RawElement = {
  type?: number;
  numInPage?: number;
  userData?: string | null;
  textBox?: {
    textContentFull?: string | null;
    textRect?: Rect | null;
    fontSize?: number | null;
    textBold?: number | null;
    textItalics?: number | null;
    textFrameStyle?: number | null;
    fontPath?: string | null;
  } | null;
};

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

/** The textboxes of one page with their roles; reads only plain values, so the elements can go. */
function scanPage(
  page: number,
  elements: RawElement[],
  titles: Rect[],
  config: ExportClassificationConfig,
  headings: HeadingContext,
): ScannedTextBox[] {
  const items: ScannedTextBox[] = [];
  for (const element of elements) {
    // Pen-edit numbers are marks on the page, not text (technical-design-pen-edits.md §3.2).
    if (isPenEditNumberElement(element as PageElementData)) {
      continue;
    }
    const rawTextBox = element.textBox;
    const text = rawTextBox?.textContentFull?.trim() ?? '';
    if (!text) {
      continue;
    }

    const fontSize = Number(rawTextBox?.fontSize ?? 0);
    const bold = (rawTextBox?.textBold ?? 0) === 1;
    const italic = (rawTextBox?.textItalics ?? 0) === 1;
    const border = Number(rawTextBox?.textFrameStyle ?? 0) !== 0;
    const rect = rawTextBox?.textRect ?? null;
    // The same "covers" as our titles use (`noteTitlesPlan.ts`).
    const underTitle = rect !== null && titles.some(title => covers(title, rect));
    const userData = typeof element.userData === 'string' ? element.userData : null;
    // Whether it is a heading is the heading rule's; the style rules sort the rest.
    const level = headingLevel({text, tag: parseBlockTag(userData), underTitle}, headings);
    items.push({
      page,
      numInPage: Number(element.numInPage ?? -1),
      userData,
      text,
      role: level > 0 ? 'heading' : classifyTextRole({fontSize, bold, italic, border, config}),
      headingLevel: level,
      underTitle,
      styleSignature: buildStyleSignature({fontSize, bold, italic, border}),
      fontSize,
      bold,
      italic,
      border,
      rect,
      fontPath: element.textBox?.fontPath ?? null,
    });
  }
  return items;
}

/** The links of ours among a page's elements. */
export function linksOf(page: number, elements: Element[]): ScannedLink[] {
  return elements.flatMap(element => {
    const link = isOwnLink(element as unknown as PageElementData) ? element.link : null;
    const to = parseBlockTag(element.userData)?.to;
    return link && to
      ? [{page, numInPage: element.numInPage, to, rect: titleRect(link), destPage: link.destPage, text: link.showText ?? ''}]
      : [];
  });
}

export async function scanTextBoxes(params: ScanParams): Promise<ScanSummary> {
  const pages = await resolvePagesToScan(params);
  const items: ScannedTextBox[] = [];
  const links: ScannedLink[] = [];
  const headings: HeadingContext = {defaultLevel: getSettings().outline.defaultHeadingLevel};

  for (const page of pages) {
    const titles = await timed('scan.titles', () => readTitleRects(params.notePath, page), {page});
    const pageElements = await timed('scan.getElements', () => readPageElements(params.notePath, page), {page});
    try {
      items.push(...scanPage(page, pageElements as unknown as RawElement[], titles, params.config, headings));
      links.push(...linksOf(page, pageElements));
    } finally {
      await recycleElements(pageElements);
    }
  }

  items.sort(compareByReadingOrder);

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
