/**
 * The pen-edit and page sections of Report a problem (technical-design-page-shift-fix.md §3):
 * every pen-edit entry of the open note and, for every page, its layers and tagged elements, read
 * when the report is written. Page numbers are 1-based, as in the UI. Pure: entries and page
 * readings come in, plain objects go out.
 */
import {MANUSCRIPT_LAYER_PREFIX, type PageLayer} from './layerNames';
import type {PenEditEntry} from './penEditModel';
import {parsePenEditUserData} from './penEditTags';
import type {Rect} from './textboxModel';

export const REPORT_PEN_EDIT_LIMIT = 200;
export const REPORT_PAGE_LIMIT = 60;

export type ReportPenEdit = {
  id: string;
  kind: string;
  state: string;
  page: number;
  number: number | null;
  mark: string | null;
  awaitingMark: boolean;
  createdAt: string;
  doneAt: string | null;
  lostAt: string | null;
  dropReason: string | null;
  recognizedLength: number;
  recognized?: string;
  /** A copy: the entry whose tag it carries. */
  copyOf?: string;
};

/** The note's entries in every state, newest first; the recognized text only with `includeText`. */
export function reportPenEdits(entries: PenEditEntry[], notePath: string, includeText: boolean): ReportPenEdit[] {
  return entries
    .filter(entry => entry.notePath === notePath)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .slice(0, REPORT_PEN_EDIT_LIMIT)
    .map(entry => {
      const text = entry.correctedText ?? entry.recognition.text;
      return {
        id: entry.id,
        kind: entry.kind,
        state: entry.state,
        page: entry.page + 1,
        number: entry.number,
        mark: entry.mark?.kind ?? null,
        awaitingMark: entry.awaitingMark !== null,
        createdAt: entry.createdAt,
        doneAt: entry.doneAt ?? null,
        lostAt: entry.lostAt ?? null,
        dropReason: entry.dropReason ?? null,
        recognizedLength: text.length,
        ...(includeText ? {recognized: text} : {}),
        ...(entry.copyOf ? {copyOf: entry.copyOf} : {}),
      };
    });
}

/** One element as the report needs it; `rect` from the recognize rect or the geometry's points. */
export type ReportElementInput = {
  type: number;
  layerNum: number | null;
  numInPage: number | null;
  userData: unknown;
  rect: Rect | null;
};

export type ReportPageInput = {
  /** 0-based. */
  page: number;
  layers: PageLayer[] | null;
  layersError?: string;
  layersMs: number | null;
  elements: ReportElementInput[] | null;
  elementsError?: string;
  elementsMs: number | null;
};

export type ReportPage = {
  page: number;
  elementCount: number | null;
  types: Record<string, number>;
  layers: PageLayer[] | null;
  layersError?: string;
  tagged: Array<{id: string; role: string; layerNum: number | null; numInPage: number | null; rect: Rect | null}>;
  elementsError?: string;
  ms: {layers: number | null; elements: number | null};
};

/**
 * One page's section. Without `includeText` only the plugin's own layer names stay; the user's
 * layer names may say what they write.
 */
export function reportPage(input: ReportPageInput, includeText: boolean): ReportPage {
  const types: Record<string, number> = {};
  const tagged: ReportPage['tagged'] = [];
  for (const element of input.elements ?? []) {
    const key = `type-${element.type}-layer-${element.layerNum ?? '?'}`;
    types[key] = (types[key] ?? 0) + 1;
    const tag = parsePenEditUserData(element.userData);
    if (tag) {
      tagged.push({id: tag.id, role: tag.role, layerNum: element.layerNum, numInPage: element.numInPage, rect: element.rect});
    }
  }
  const layers = input.layers?.map(layer =>
    includeText || layer.name.startsWith(MANUSCRIPT_LAYER_PREFIX) || layer.layerId <= 0
      ? layer
      : {...layer, name: `[${layer.name.length} characters]`},
  );
  return {
    page: input.page + 1,
    elementCount: input.elements ? input.elements.length : null,
    types,
    layers: layers ?? null,
    ...(input.layersError ? {layersError: input.layersError} : {}),
    tagged,
    ...(input.elementsError ? {elementsError: input.elementsError} : {}),
    ms: {layers: input.layersMs, elements: input.elementsMs},
  };
}

/** Which numbers in the report count from 1 and which from 0. */
export const PAGE_NUMBERING = {note: 1, penEdits: 1, pages: 1, syncLog: 1, markers: 0} as const;
