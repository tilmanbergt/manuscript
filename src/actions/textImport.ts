import {fileName} from '../domain/devicePath';
import {paginateTextboxBlocksIntoPages, type TextboxBlockPage} from '../domain/blockPagination';
import {appendFontWarning} from '../domain/fontPaths';
import {
  sourceImportBlocks,
  summarizeTextboxImportBlocks,
  type TextboxImportBlock,
  type TextboxImportBlockSummary,
} from '../domain/importParsing';
import {
  buildInsertPages,
  buildPreviewText,
  countCreatedPages,
  countPlannedTextboxes,
  getRecommendedInsertMode,
  normalizeImportedText,
  pageHasContentInImportArea,
  resolveEffectiveInsertMode,
  type PlannedTextboxPage,
  type TextboxImportPlan,
} from '../domain/importPlan';
import {
  isLinkedImport,
  resolveTextboxImportPath,
  sourceLinesOf,
  type TextboxImportInsertMode,
  type TextboxImportParagraphSeparator,
  type TextboxImportSettings,
} from '../domain/importSettings';
import {addSummaries, parseSourceBlocks, type SourceLines, type SourceSummary} from '../domain/sourceBlocks';
import type {NoteLinks} from '../domain/noteLinks';
import {dividerText} from '../domain/sourceRecord';
import {countWords} from '../domain/textSplitting';
import {readUtf8TextFile} from '../storage/importFile';
import {readNoteLinks} from '../storage/sourceStore';
import {getCurrentNoteContext, readNoteInfo, readNotePageCount, type CurrentNoteContext} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {rememberWrittenPages} from './manuscriptCache';
import {insertTextboxPages} from '../supernote/noteTextInsertion';
import {getSettings} from '../storage/settingsFile';
import {startsPage, textArea, type PageLayout} from '../domain/pageLayout';
import {
  addTitles,
  checkNotLinkedYet,
  linkedName,
  linkImport,
  writeFirstIndex,
  type FolderImport,
  type ImportFile,
} from './importLinking';
import {folderName} from './folderLink';
import {textEndPage} from './asideArea';
import {getFontWarning, measureTextboxHeight, resetFontWarnings} from '../supernote/textboxMetrics';
import {logWarn} from '../utils/log';

/**
 * The text import behind "Import Text File": read the file, plan the textboxes and pages for the
 * current note, show the preview, and insert them. Every import reads the file with
 * `parseSourceBlocks` and makes one textbox per block (`sourceImportBlocks`); the planning is in
 * `src/domain/importPlan.ts` and the pagination in `src/domain/blockPagination.ts`.
 *
 * A linked import (technical-design-source-link.md §3) places one textbox per block of the file
 * (`domain/sourceBlocks.ts`), tags each with its block and writes the file's record before the
 * textboxes, so changes can be written back to the file later. Each linked file starts with a
 * divider (its name under a NOTE title, technical-design-linked-files.md §2); a note that has
 * linked files gets more files only linked and after its last page.
 */

export type TextboxImportProgressUpdate = {
  message: string;
};

export type TextboxImportExecutionOptions = {
  onProgress?: (update: TextboxImportProgressUpdate) => void;
};

export type TextboxImportResult = {
  message: string;
  sourcePath: string;
  createdPageCount: number;
  insertedTextboxCount: number;
  characterCount: number;
  wordCount: number;
  effectiveInsertMode: Exclude<TextboxImportInsertMode, 'auto'>;
  /** The linked file's record id, when the import was linked. */
  sourceId: string | null;
  /** Every linked file of the import (a folder: all of them). */
  sourceIds: string[];
};

export type TextboxImportPreview = {
  sourcePath: string;
  characterCount: number;
  wordCount: number;
  lineCount: number;
  paragraphCount: number;
  headingCount: number;
  h1Count: number;
  h2Count: number;
  h3Count: number;
  blockCount: number;
  paragraphSeparator: TextboxImportParagraphSeparator;
  expectedTextboxCount: number;
  expectedCreatedPageCount: number;
  currentPageHasImportAreaContent: boolean;
  recommendedInsertMode: Exclude<TextboxImportInsertMode, 'auto'>;
  effectiveInsertMode: Exclude<TextboxImportInsertMode, 'auto'>;
  startPreview: string;
  endPreview: string;
  /** The page the import starts from (0-based) and its size in page pixels. */
  currentPage: number;
  pageSize: {width: number; height: number};
  /** The first planned pages with their textboxes, to draw them to scale. */
  pages: PlannedTextboxPage[];
  plannedPageCount: number;
  /** A linked import: what the file contains (technical-design-source-link.md §3). */
  source: SourceSummary | null;
  /** Adding to a note with linked files: how many it has and the page the file goes after. */
  addingTo: {fileCount: number; afterPage: number} | null;
  /** How many files are imported (a folder: its chosen files). */
  fileCount: number;
};

/** How many planned pages the preview carries; the counts cover all of them. */
const PREVIEW_PAGE_LIMIT = 3;
const BLANK_TEMPLATE_NAME = 'style_white';

async function buildImportPlan(params: {
  settings: TextboxImportSettings;
  context: CurrentNoteContext;
  blocks: TextboxImportBlock[];
}): Promise<TextboxImportPlan> {
  const layout = getSettings().layout;
  const maxRect = textArea(params.context.pageSize, layout);
  const currentPageHasImportAreaContent = pageHasContentInImportArea(
    params.context.pageElements,
    maxRect,
  );
  const recommendedInsertMode = getRecommendedInsertMode(
    currentPageHasImportAreaContent,
  );
  const effectiveInsertMode = resolveEffectiveInsertMode({
    selectedInsertMode: params.settings.insertMode,
    recommendedInsertMode,
  });

  const {blocks} = params;
  if (blocks.length === 0) {
    throw new Error('No import blocks were planned.');
  }
  const blockSummary: TextboxImportBlockSummary = summarizeTextboxImportBlocks(blocks);
  const blockPages: TextboxBlockPage[] = await paginateTextboxBlocksIntoPages({
    blocks,
    maxRect,
    fontPath: params.settings.structure.fontPath,
    blockGap: layout.blockGap,
    headingGap: layout.headingGap,
    breakBefore: block => blockStartsPage(block, layout),
    addExplicitEmptyLineHeight: false,
    measureHeight: measureTextboxHeight,
  });
  const pages: PlannedTextboxPage[] = blockPages.map(page => ({chunks: page.chunks}));

  if (pages.length === 0 || countPlannedTextboxes(pages) === 0) {
    throw new Error('No import pages were planned.');
  }

  return {
    pages,
    currentPageHasImportAreaContent,
    recommendedInsertMode,
    effectiveInsertMode,
    expectedCreatedPageCount: countCreatedPages({
      plannedPageCount: pages.length,
      effectiveInsertMode,
    }),
    expectedTextboxCount: countPlannedTextboxes(pages),
    blockSummary,
  };
}


/** A linked file's divider starts a page, a heading by its level. */
function blockStartsPage(block: TextboxImportBlock, layout: PageLayout): boolean {
  const level = block.role === 'heading1' ? 1 : block.role === 'heading2' ? 2 : block.role === 'heading3' ? 3 : null;
  return startsPage({kind: block.divider ? 'file' : level ? 'heading' : 'paragraph', level}, layout);
}

type ImportText = {
  /** Cleaned up, for the counts and the preview text. */
  text: string;
  /** A linked import's files with their blocks; empty for an unlinked import. */
  files: ImportFile[];
  /** The textboxes, one per block of the files. */
  blocks: TextboxImportBlock[];
};

/**
 * Where an import goes (technical-design-linked-files.md §2.2): a note with linked files gets more
 * files only linked and only after its last page; otherwise the settings decide.
 */

/**
 * What is imported: the settings' file, a folder's files, or files added to a note's links from
 * the Manuscript card (`adding`: the new files of its folder, or one more file).
 */
type ImportRequest = {
  settings: TextboxImportSettings;
  folder?: FolderImport;
  addPaths?: string[];
};

function requestPaths(request: ImportRequest): string[] {
  if (request.addPaths) {
    return request.addPaths;
  }
  if (request.folder) {
    const {path, names} = request.folder;
    return names.map(name => `${path}/${name}`);
  }
  return [resolveTextboxImportPath(request.settings)];
}

type ImportTarget = {
  links: NoteLinks | null;
  linked: boolean;
  /** Set when adding to a linked note: the last page of its text (before the aside area), the import goes after it. */
  lastPage: number | null;
};

async function importTarget(request: ImportRequest, notePath: string): Promise<ImportTarget> {
  const links = await readNoteLinks(notePath);
  if (!links) {
    if (request.folder && request.folder.names.length === 0) {
      throw new Error('Choose at least one file of the folder.');
    }
    return {links: null, linked: !!request.folder || isLinkedImport(request.settings), lastPage: null};
  }
  if (request.folder) {
    throw new Error('This note has linked files already: bind a folder to a note without them.');
  }
  if (links.mode === 'folder' && !request.addPaths) {
    throw new Error(
      `This note is bound to the folder ${folderName(links.folder?.path ?? '')}: add its new files from Manuscript → Files.`,
    );
  }
  const {pageCount} = await readNoteInfo();
  return {links, linked: true, lastPage: await textEndPage(notePath, pageCount)};
}

/**
 * The settings a linked import uses: linked, in paragraph boxes; into a note that has linked files
 * already, after the last page of its text.
 */
function effectiveSettings(settings: TextboxImportSettings, target: ImportTarget): TextboxImportSettings {
  if (!target.linked) {
    return settings;
  }
  const linked = {...settings, linkToFile: true};
  return target.lastPage === null ? linked : {...linked, insertMode: 'afterCurrentPage'};
}

/**
 * Where paragraphs end in the files read: a note bound to a folder keeps the folder's choice for
 * the files added later; otherwise the import's "Paragraphs" choice.
 */
function readerLines(settings: TextboxImportSettings, target: ImportTarget): SourceLines {
  return target.links?.folder?.lines ?? sourceLinesOf(settings.structure);
}

/** The note context with the last page as the current one, when adding to a linked note. */
function targetContext(context: CurrentNoteContext, target: ImportTarget): CurrentNoteContext {
  return target.lastPage === null ? context : {...context, currentPage: target.lastPage};
}

async function readImportText(
  settings: TextboxImportSettings,
  paths: string[],
  target: ImportTarget,
): Promise<ImportText> {
  const read: ImportFile[] = [];
  const texts: string[] = [];
  const lines = readerLines(settings, target);
  for (const path of paths) {
    const raw = await readUtf8TextFile(path);
    const text = normalizeImportedText(raw);
    if (!text) {
      throw new Error(`${fileName(path)} is empty.`);
    }
    texts.push(text);
    const parsed = parseSourceBlocks(raw, {lines});
    if (parsed.blocks.length === 0) {
      throw new Error(`${fileName(path)} has no text outside its frontmatter.`);
    }
    read.push({path, raw, parsed});
  }
  const text = texts.join('\n\n');
  if (!target.linked) {
    const blocks = read.flatMap(file => sourceImportBlocks(file.parsed.blocks, settings.structure, undefined, {original: file.raw}));
    return {text, files: [], blocks};
  }
  const blocks = read.flatMap((file, index) =>
    sourceImportBlocks(file.parsed.blocks, settings.structure, {index, divider: dividerText(file.path)}),
  );
  return {text, files: read, blocks};
}

export async function getTextboxImportPreview(
  chosen: TextboxImportSettings,
  folder?: FolderImport,
): Promise<TextboxImportPreview> {
  const request: ImportRequest = {settings: chosen, folder};
  const paths = requestPaths(request);
  const sourcePath = paths[0] ?? '';
  const noteContext = await getCurrentNoteContext();

  try {
    const target = await importTarget(request, noteContext.notePath);
    const settings = effectiveSettings(chosen, target);
    const context = targetContext(noteContext, target);
    const {text, files, blocks} = await readImportText(settings, paths, target);
    const plan = await buildImportPlan({
      settings,
      context,
      blocks,
    });

    return {
      sourcePath,
      characterCount: text.length,
      wordCount: countWords(text),
      lineCount: text.split('\n').length,
      paragraphCount: plan.blockSummary.paragraphCount,
      headingCount: plan.blockSummary.headingCount,
      h1Count: plan.blockSummary.h1Count,
      h2Count: plan.blockSummary.h2Count,
      h3Count: plan.blockSummary.h3Count,
      blockCount: plan.blockSummary.blockCount,
      paragraphSeparator: settings.structure.paragraphSeparator,
      expectedTextboxCount: plan.expectedTextboxCount,
      expectedCreatedPageCount: plan.expectedCreatedPageCount,
      currentPageHasImportAreaContent: plan.currentPageHasImportAreaContent,
      recommendedInsertMode: plan.recommendedInsertMode,
      effectiveInsertMode: plan.effectiveInsertMode,
      startPreview: buildPreviewText(text, true),
      endPreview: buildPreviewText(text, false),
      currentPage: context.currentPage,
      pageSize: {width: context.pageSize.width, height: context.pageSize.height},
      pages: plan.pages.slice(0, PREVIEW_PAGE_LIMIT),
      plannedPageCount: plan.pages.length,
      source: files.length > 0 ? addSummaries(files.map(file => file.parsed.summary)) : null,
      addingTo: target.links ? {fileCount: target.links.sources.length, afterPage: context.currentPage} : null,
      fileCount: paths.length,
    };
  } finally {
    await recycleElements(noteContext.pageElements);
  }
}

/**
 * Imports the text file and appends a warning to the message when a font couldn't be read, because
 * then the textboxes were sized with a standard font (`src/domain/fontPaths.ts`).
 */
export async function performTextboxImport(
  settings: TextboxImportSettings,
  options?: TextboxImportExecutionOptions,
  folder?: FolderImport,
): Promise<TextboxImportResult> {
  resetFontWarnings();
  const result = await runTextboxImport({settings, folder}, options);
  return {...result, message: appendFontWarning(result.message, getFontWarning())};
}

/**
 * Adds files to a note with linked files, after its last page (Manuscript → Files: a folder's new
 * files, or files left out before). Returns the result with the new files' source ids.
 */
export async function addLinkedFiles(
  paths: string[],
  options?: TextboxImportExecutionOptions,
): Promise<TextboxImportResult> {
  resetFontWarnings();
  const result = await runTextboxImport({settings: getSettings().import, addPaths: paths}, options);
  return {...result, message: appendFontWarning(result.message, getFontWarning())};
}

async function runTextboxImport(
  request: ImportRequest,
  options?: TextboxImportExecutionOptions,
): Promise<TextboxImportResult> {
  const paths = requestPaths(request);
  const sourcePath = paths[0] ?? '';

  options?.onProgress?.({message: 'Reading current note context...'});
  const noteContext = await getCurrentNoteContext();

  try {
    const target = await importTarget(request, noteContext.notePath);
    const settings = effectiveSettings(request.settings, target);
    const context = targetContext(noteContext, target);
    await checkNotLinkedYet(target.links, paths);

    options?.onProgress?.({message: paths.length > 1 ? `Reading ${paths.length} files...` : 'Reading import file...'});
    const {text, files, blocks} = await readImportText(settings, paths, target);

    options?.onProgress?.({message: 'Planning import pages...'});
    const plan = await buildImportPlan({
      settings,
      context,
      blocks,
    });

    // The records go first: an import that stops halfway still leaves a usable link.
    const linked = target.linked
      ? await linkImport({files, plan, notePath: context.notePath, links: target.links, folder: request.folder})
      : null;
    const records = linked?.records ?? [];

    const pages = buildInsertPages({
      pages: plan.pages,
      currentPage: context.currentPage,
      effectiveInsertMode: plan.effectiveInsertMode,
    });

    options?.onProgress?.({
      message:
        plan.effectiveInsertMode === 'currentPage'
          ? `Inserting on current page plus ${plan.expectedCreatedPageCount} new page(s)...`
          : `Creating ${plan.expectedCreatedPageCount} new page(s)...`,
    });

    const insertResult = await insertTextboxPages({
      notePath: context.notePath,
      currentPage: context.currentPage,
      pages,
      templateName: BLANK_TEMPLATE_NAME,
      onProgress: update => {
        options?.onProgress?.(update);
      },
    });

    await rememberCreatedPages(context.notePath, pages.filter(page => page.createPage !== false).map(page => page.pageNumber));

    options?.onProgress?.({message: 'Adding the titles...'});
    let titleNote = await addTitles(context.notePath, pages);
    if (linked?.links.folder?.ordered && request.folder) {
      titleNote += await writeFirstIndex(linked.links, records.map(record => record.filePath));
    }

    const protectedCount = files.reduce((sum, file) => sum + file.parsed.summary.protectedCount, 0);
    const linkedNote =
      records.length > 0
        ? ` ${protectedCount ? `${protectedCount} kept as is · ` : ''}Linked to ${linkedName(records, request.folder)}.${titleNote}`
        : '';
    return {
      message: `Imported ${insertResult.insertedTextboxCount} textbox(es) and created ${insertResult.createdPageCount} new page(s).${linkedNote || titleNote}`,
      sourceId: records[0]?.sourceId ?? null,
      sourceIds: records.map(record => record.sourceId),
      sourcePath,
      createdPageCount: insertResult.createdPageCount,
      insertedTextboxCount: insertResult.insertedTextboxCount,
      characterCount: text.length,
      wordCount: countWords(text),
      effectiveInsertMode: plan.effectiveInsertMode,
    };
  } finally {
    await recycleElements(noteContext.pageElements);
  }
}

/**
 * The pages an import created hold only its textboxes: the Review shows them as done at once and
 * checks them first (technical-design-review-speed.md §5). A failure here only costs that.
 */
async function rememberCreatedPages(notePath: string, pages: number[]): Promise<void> {
  if (pages.length === 0) {
    return;
  }
  try {
    rememberWrittenPages(notePath, await readNotePageCount(notePath), pages);
  } catch (error) {
    logWarn('TextImport', 'created pages not remembered', error);
  }
}

export type {FolderImport};
