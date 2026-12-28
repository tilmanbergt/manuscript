/**
 * Write Diagnostic Data (technical-design-release-readiness.md §4): one JSON file in EXPORT for a bug
 * report - build, device, the open note, settings, the last marks read, the note's pen-edit entries,
 * every page's layers and tagged elements, the page sync's decisions, timings and the session's
 * errors (technical-design-page-shift-fix.md §3), the current page's textboxes without their words; the
 * current page's text only when `includeText`. Reading the note may fail (no note
 * open, a host error): the report is written anyway and says why.
 */
import {fileName} from '../domain/devicePath';
import {calmTaggingSnapshot} from './calmTagging';
import {Dimensions, Platform} from 'react-native';
import {BUILD_INFO} from '../generated/buildInfo';
import {titleRect} from '../domain/noteTitlesPlan';
import type {Rect} from '../domain/textboxModel';
import {countEvents, summarizePerf} from '../domain/perfLog';
import {
  buildProblemReport,
  reportFileName,
  type ReportBuild,
  type ReportDevice,
  type ReportNote,
} from '../domain/problemReport';
import {
  reportPage,
  reportPenEdits,
  reportTextboxes,
  REPORT_PAGE_LIMIT,
  type ReportElementInput,
  type ReportPage,
  type ReportPageInput,
  type ReportPenEdit,
  type ReportTextbox,
} from '../domain/reportSections';
import {readPenEditIndex} from '../storage/penEditStore';
import {readNoteLinks} from '../storage/sourceStore';
import {getSettings} from '../storage/settingsFile';
import {writeJsonExportFile} from '../storage/exportFile';
import {getCurrentNoteContext, readNotePageCount, readPageElements} from '../supernote/noteElements';
import {recycleElements} from '../supernote/sdkElements';
import {readTitleRects} from '../supernote/noteTitles';
import {getPageLayers} from '../supernote/noteLayers';
import {markerDiagnostics} from '../utils/editMarkerLog';
import {sessionErrorSnapshot} from '../utils/errorLog';
import {perfLog, timed} from '../utils/perf';
import {pageSyncLogSnapshot} from '../utils/penEditSyncLog';
import {diagnosticsPagesRead} from './markerCalibration';
import {elementRect} from '../supernote/elementRect';
import {parseTagStepLines, TAG_LOG_REPORT_LINES} from '../domain/tagStepLog';
import {readTagStepLines} from '../storage/tagStepLogFile';
import {flushTagStepLog} from './tagStepLog';
import {logWarn} from '../utils/log';

export function reportBuild(): ReportBuild {
  return {
    label: BUILD_INFO.label,
    version: BUILD_INFO.version,
    versionCode: BUILD_INFO.versionCode,
    commit: BUILD_INFO.commit,
    snPluginLib: BUILD_INFO.snPluginLib,
  };
}

export function reportDevice(): ReportDevice {
  const constants = (Platform.constants ?? {}) as Record<string, unknown>;
  const text = (key: string): string | null => (typeof constants[key] === 'string' && constants[key] ? String(constants[key]) : null);
  const release = text('Release');
  const screen = (() => {
    try {
      const {width, height, scale} = Dimensions.get('screen');
      return {width, height, scale};
    } catch {
      return null;
    }
  })();
  return {
    model: text('Model'),
    manufacturer: text('Manufacturer') ?? text('Brand'),
    os: [release ? `Android ${release}` : null, text('Fingerprint')].filter(Boolean).join(' · ') || null,
    screen,
  };
}


type NoteRead = {
  note: ReportNote | null;
  noteError?: string;
  pageText: string[] | null;
  textboxes: ReportTextbox[] | null;
  notePath: string | null;
};

async function readNote(includeText: boolean): Promise<NoteRead> {
  try {
    const context = await getCurrentNoteContext();
    const pageCount = await readNotePageCount(context.notePath).catch(() => null);
    const links = await readNoteLinks(context.notePath).catch(() => null);
    // Same elements and order as `reportTextboxes`, so text i belongs to textbox i.
    const pageText = includeText
      ? context.pageElements.filter(element => element.textBox).map(element => element.textBox?.textContentFull ?? '')
      : null;
    const textboxes = reportTextboxes(context.pageElements);
    return {
      note: {
        name: fileName(context.notePath),
        pageCount,
        currentPage: context.currentPage + 1,
        pageSize: context.pageSize ? {width: context.pageSize.width, height: context.pageSize.height} : null,
        linked: links ? {mode: links.mode, count: links.sources.length} : null,
      },
      pageText,
      textboxes,
      notePath: context.notePath,
    };
  } catch (error) {
    return {note: null, noteError: String(error), pageText: includeText ? [] : null, textboxes: null, notePath: null};
  }
}

const elapsed = (start: number) => Math.round((Date.now() - start) * 10) / 10;

const titlePlaces = (rects: Rect[]): string =>
  JSON.stringify(rects.map(rect => [rect.left, rect.top, rect.right, rect.bottom].map(Math.round).join()).sort());

/** One page's layers and elements as the report needs them; a failed call is recorded, not thrown. */
async function readReportPage(notePath: string, page: number): Promise<ReportPageInput> {
  const input: ReportPageInput = {page, layers: null, layersMs: null, elements: null, elementsMs: null};
  let start = Date.now();
  try {
    input.layers = await getPageLayers(notePath, page);
    input.layersMs = elapsed(start);
  } catch (error) {
    input.layersError = String(error);
  }
  start = Date.now();
  let elements: Awaited<ReturnType<typeof readPageElements>> = [];
  try {
    elements = await readPageElements(notePath, page);
    input.elementsMs = elapsed(start);
    input.elements = elements.map(
      (element): ReportElementInput => ({
        type: element.type,
        layerNum: typeof element.layerNum === 'number' ? element.layerNum : null,
        numInPage: typeof element.numInPage === 'number' ? element.numInPage : null,
        userData: element.userData,
        rect: elementRect(element),
      }),
    );
    const titles = elements.flatMap(element => (element.title ? [titleRect(element.title)] : []));
    const listed = await readTitleRects(notePath, page).catch(() => null);
    input.titlesAgree = listed && titlePlaces(listed) === titlePlaces(titles);
  } catch (error) {
    input.elementsError = String(error);
  } finally {
    await recycleElements(elements);
  }
  return input;
}

/**
 * Every page's layers and tagged elements (technical-design-page-shift-fix.md §3), read now so the
 * report doesn't depend on what the Review has cached. At most `REPORT_PAGE_LIMIT` pages.
 */
async function readReportPages(
  notePath: string,
  pageCount: number,
  includeText: boolean,
  onProgress?: (text: string) => void,
): Promise<ReportPage[]> {
  const count = Math.min(pageCount, REPORT_PAGE_LIMIT);
  return timed(
    'report.pages',
    async () => {
      const pages: ReportPage[] = [];
      for (let page = 0; page < count; page++) {
        onProgress?.(`Reading page ${page + 1} of ${count}…`);
        pages.push(reportPage(await readReportPage(notePath, page), includeText));
      }
      return pages;
    },
    {pages: count},
  );
}

async function readReportPenEdits(
  notePath: string,
  includeText: boolean,
): Promise<{penEdits: ReportPenEdit[] | null; penEditsError?: string}> {
  try {
    const {index} = await readPenEditIndex();
    return {penEdits: reportPenEdits(index.entries, notePath, includeText)};
  } catch (error) {
    return {penEdits: null, penEditsError: String(error)};
  }
}

/** Writes the report to EXPORT and returns its path; `onProgress` hears which page is being read. */
export async function writeProblemReport(includeText: boolean, onProgress?: (text: string) => void): Promise<string> {
  const createdAt = new Date().toISOString();
  const {note, noteError, pageText, textboxes, notePath} = await readNote(includeText);
  const penEdits = notePath ? await readReportPenEdits(notePath, includeText) : {penEdits: null};
  const pages =
    notePath && note?.pageCount
      ? await readReportPages(notePath, note.pageCount, includeText, onProgress).catch(error => {
          logWarn('Report', 'pages not read', error);
          return null;
        })
      : null;
  const perfEntries = perfLog.entries();
  const report = buildProblemReport({
    createdAt,
    build: reportBuild(),
    device: reportDevice(),
    note,
    noteError,
    settings: getSettings(),
    markers: {...markerDiagnostics.snapshot(), pages: diagnosticsPagesRead()},
    timings: {
      entryCount: perfEntries.length,
      droppedCount: perfLog.droppedCount(),
      summary: summarizePerf(perfEntries),
      events: countEvents(perfEntries),
    },
    errors: sessionErrorSnapshot(),
    pageText,
    textboxes,
    ...penEdits,
    pages,
    syncLog: pageSyncLogSnapshot(),
    tagSteps: {
      enabled: getSettings().diagnostics.logTagSteps,
      lines: parseTagStepLines(await flushTagStepLog().then(() => readTagStepLines(TAG_LOG_REPORT_LINES))),
    },
    calmTagging: calmTaggingSnapshot(),
  });
  return writeJsonExportFile(reportFileName(createdAt), report);
}
