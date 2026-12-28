/**
 * What the Outline, the linked files and the export read from the note in memory: every textbox with
 * its role, style and heading level, and our links (technical-design-note-model.md §5.1). Pure.
 */
import {parseBlockTag} from '../blockTag';
import {
  buildStyleSignature,
  classifyTextRole,
  compareByReadingOrder,
  type NoteScan,
  type ScannedLink,
  type ScannedTextBox,
} from '../exportClassification';
import type {ExportClassificationConfig} from '../exportConfig';
import {headingLevel, type HeadingContext} from '../headingRule';
import {covers, titleRect} from '../noteTitlesPlan';
import {isPenEditNumberElement} from '../textboxEditPlan';
import {isOwnLink} from '../thinkingLinks';
import type {NotePage} from './model';

/** The textboxes of one page with their roles. */
function scanPage(
  page: number,
  elements: NotePage,
  config: ExportClassificationConfig,
  headings: HeadingContext,
): ScannedTextBox[] {
  const titles = elements.flatMap(element => (element.title && element.title.width > 0 && element.title.height > 0 ? [titleRect(element.title)] : []));
  const items: ScannedTextBox[] = [];
  for (const element of elements) {
    // Pen-edit numbers are marks on the page, not text (technical-design-pen-edits.md §3.2).
    if (isPenEditNumberElement(element)) {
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
    const {userData} = element;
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
export function linksOf(page: number, elements: NotePage): ScannedLink[] {
  return elements.flatMap(element => {
    const link = isOwnLink(element) ? element.link : null;
    const to = parseBlockTag(element.userData)?.to;
    return link && to ? [{page, numInPage: element.numInPage, to, rect: titleRect(link), destPage: link.destPage, text: link.showText}] : [];
  });
}

/** The textboxes in reading order and our links on these pages (page number and elements). */
export function scanOf(
  pages: Array<[number, NotePage]>,
  config: ExportClassificationConfig,
  headings: HeadingContext,
): NoteScan {
  return {
    items: pages.flatMap(([page, elements]) => scanPage(page, elements, config, headings)).sort(compareByReadingOrder),
    links: pages.flatMap(([page, elements]) => linksOf(page, elements)),
  };
}
