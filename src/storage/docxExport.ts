import {Document, HeadingLevel, Packer, Paragraph, TextRun} from 'docx';
import {writeExportFile} from './exportFile';
import {getIncludedScanItems, type ScanSummary} from '../domain/exportClassification';
import {headingTitleOf} from '../domain/headingText';

export const MAX_EXPORT_ITEM_COUNT = 999;

function buildTimestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function logExport(message: string, payload?: unknown): void {
  if (payload === undefined) {
    console.log(`[DocxExport] ${message}`);
    return;
  }

  try {
    console.log(`[DocxExport] ${message}`, JSON.stringify(payload));
  } catch {
    console.log(`[DocxExport] ${message}`, String(payload));
  }
}

export async function exportScannedDocx(params: {
  scan: ScanSummary;
  includeComments: boolean;
  onProgress?: (message: string) => void;
}): Promise<{
  exportPath: string;
  exportedItemCount: number;
  base64Length: number;
}> {
  const {scan, includeComments, onProgress} = params;
  const includedItems = getIncludedScanItems(scan, includeComments);

  logExport('prepare:start', {
    scope: scan.scope,
    scannedPages: scan.scannedPages.length,
    totalItems: scan.items.length,
    includedItems: includedItems.length,
    includeComments,
  });

  if (includedItems.length === 0) {
    logExport('prepare:empty');
    throw new Error('There is no exportable content in the current scan.');
  }

  if (includedItems.length > MAX_EXPORT_ITEM_COUNT) {
    logExport('prepare:tooManyItems', {
      includedItems: includedItems.length,
      limit: MAX_EXPORT_ITEM_COUNT,
    });
    throw new Error(
      `This export contains ${includedItems.length} text boxes, which is above the temporary safety limit of ${MAX_EXPORT_ITEM_COUNT}. Please try a smaller page range first.`,
    );
  }

  const fileName = `notedraft-export-${buildTimestamp()}.docx`;

  onProgress?.('Building DOCX document...');
  const children = includedItems.map(item => {
    if (item.role === 'heading') {
      // Its level is the heading rule's (`headingRule.ts`, as in the Outline); its #s aren't written.
      const level = item.headingLevel ?? 1;
      return new Paragraph({
        text: headingTitleOf(item.text),
        heading: level === 3 ? HeadingLevel.HEADING_3 : level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_1,
      });
    }

    if (item.role === 'comment') {
      return new Paragraph({
        children: [
          new TextRun({
            text: item.text,
            italics: true,
          }),
        ],
      });
    }

    return new Paragraph({
      text: item.text,
    });
  });

  logExport('document:childrenBuilt', {
    paragraphCount: children.length,
  });

  const document = new Document({
    sections: [
      {
        children,
      },
    ],
  });

  onProgress?.('Packing DOCX into memory...');
  logExport('packer:start');
  const base64 = await Packer.toBase64String(document);
  const base64Length = base64.length;
  logExport('packer:done', {base64Length});

  onProgress?.('Writing DOCX into EXPORT...');
  logExport('filesystem:write:start', {fileName});
  const exportPath = await writeExportFile(fileName, base64, 'base64', 'the DOCX file').catch(error => {
    logExport('filesystem:write:failed', {fileName, error: String(error)});
    throw error;
  });
  logExport('filesystem:write:done', {exportPath});

  return {
    exportPath,
    exportedItemCount: includedItems.length,
    base64Length,
  };
}
