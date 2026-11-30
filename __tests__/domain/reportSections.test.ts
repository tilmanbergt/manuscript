import {buildProblemReport, type ProblemReportInput} from '../../src/domain/problemReport';
import {WAITING_RECOGNITION, type PenEditEntry} from '../../src/domain/penEditModel';
import {
  PAGE_NUMBERING,
  REPORT_PEN_EDIT_LIMIT,
  reportPage,
  reportPenEdits,
  type ReportPageInput,
} from '../../src/domain/reportSections';

const NOTE = '/storage/emulated/0/Note/Coach.note';

const entry = (id: string, overrides: Partial<PenEditEntry> = {}): PenEditEntry => ({
  id,
  kind: 'replacement',
  notePath: NOTE,
  page: 3,
  number: 2,
  createdAt: '2026-11-26T08:00:00.000Z',
  rect: {left: 0, top: 0, right: 1, bottom: 1},
  strokeRects: [],
  iconRect: {left: 0, top: 0, right: 1, bottom: 1},
  strokesTagged: true,
  mark: {kind: 'replace', strikeRect: {left: 0, top: 0, right: 1, bottom: 1}, modifierRects: []} as any,
  hasPicture: true,
  recognition: {...WAITING_RECOGNITION, status: 'done', text: 'neue Worte'},
  correctedText: null,
  state: 'dropped',
  doneAt: '2026-11-30T06:15:00.000Z',
  awaitingMark: null,
  edges: null,
  ...overrides,
});

describe('report: pen edits', () => {
  it("lists the note's entries in every state, newest first, pages 1-based, text only when ticked", () => {
    const entries = [
      entry('old', {createdAt: '2026-11-20T08:00:00.000Z'}),
      entry('new', {createdAt: '2026-11-27T08:00:00.000Z', state: 'lost', lostAt: '2026-11-30T06:00:00.000Z'}),
      entry('other', {notePath: '/storage/emulated/0/Note/Other.note'}),
    ];
    const without = reportPenEdits(entries, NOTE, false);
    expect(without.map(item => item.id)).toEqual(['new', 'old']);
    expect(without[0]).toEqual({
      id: 'new',
      kind: 'replacement',
      state: 'lost',
      page: 4,
      number: 2,
      mark: 'replace',
      awaitingMark: false,
      createdAt: '2026-11-27T08:00:00.000Z',
      doneAt: '2026-11-30T06:15:00.000Z',
      lostAt: '2026-11-30T06:00:00.000Z',
      dropReason: null,
      recognizedLength: 10,
    });
    expect(reportPenEdits(entries, NOTE, true)[0].recognized).toBe('neue Worte');
  });

  it(`keeps at most ${REPORT_PEN_EDIT_LIMIT}`, () => {
    const many = Array.from({length: REPORT_PEN_EDIT_LIMIT + 5}, (_, n) => entry(`e${n}`));
    expect(reportPenEdits(many, NOTE, false)).toHaveLength(REPORT_PEN_EDIT_LIMIT);
  });
});

describe('report: pages', () => {
  const input: ReportPageInput = {
    page: 4,
    layers: [
      {layerId: -1, name: 'Background', isVisible: true, isCurrentLayer: false},
      {layerId: 0, name: 'Main', isVisible: true, isCurrentLayer: true},
      {layerId: 1, name: 'Ideen', isVisible: true, isCurrentLayer: false},
      {layerId: 2, name: 'ManuscriptID-k3f9q2', isVisible: false, isCurrentLayer: false},
    ],
    layersMs: 12.5,
    elements: [
      {type: 500, layerNum: 0, numInPage: 1, userData: null, rect: null},
      {type: 700, layerNum: 0, numInPage: 17, userData: 'tbh:pe:pe-20261130-112700-968:snippet', rect: {left: 1, top: 2, right: 3, bottom: 4}},
      {type: 0, layerNum: 1, numInPage: 4, userData: 'tbh:pe:pe-20261130-112700-968:stroke', rect: null},
    ],
    elementsMs: 64,
  };

  it('counts types per layer, lists the tagged elements, pages 1-based', () => {
    const page = reportPage(input, true);
    expect(page.page).toBe(5);
    expect(page.elementCount).toBe(3);
    expect(page.types).toEqual({'type-500-layer-0': 1, 'type-700-layer-0': 1, 'type-0-layer-1': 1});
    expect(page.tagged).toEqual([
      {id: 'pe-20261130-112700-968', role: 'snippet', layerNum: 0, numInPage: 17, rect: {left: 1, top: 2, right: 3, bottom: 4}},
      {id: 'pe-20261130-112700-968', role: 'stroke', layerNum: 1, numInPage: 4, rect: null},
    ]);
    expect(page.ms).toEqual({layers: 12.5, elements: 64});
  });

  it("hides the user's own layer names unless the text is included", () => {
    expect(reportPage(input, false).layers?.map(layer => layer.name)).toEqual([
      'Background',
      'Main',
      '[5 characters]',
      'ManuscriptID-k3f9q2',
    ]);
    expect(reportPage(input, true).layers?.[2].name).toBe('Ideen');
  });

  it('records a page that could not be read', () => {
    const page = reportPage({page: 0, layers: null, layersMs: null, layersError: 'busy', elements: null, elementsMs: null, elementsError: 'busy'}, false);
    expect(page).toEqual(expect.objectContaining({page: 1, elementCount: null, layers: null, layersError: 'busy', elementsError: 'busy', tagged: []}));
  });
});

describe('report: new sections in the file', () => {
  const base: ProblemReportInput = {
    createdAt: '2026-11-30T10:00:00.000Z',
    build: {label: 'x', version: '0', versionCode: 1, commit: 'c', snPluginLib: '0'},
    device: {model: null, manufacturer: null, os: null, screen: null},
    note: null,
    settings: {},
    markers: {entries: [], droppedCount: 0, pages: []},
    timings: {entryCount: 0, droppedCount: 0, summary: [], events: {}},
    errors: {entries: [], droppedCount: 0},
    pageText: null,
  };

  it('carries pen edits, pages, the sync log and how pages are numbered', () => {
    const report = buildProblemReport({
      ...base,
      penEdits: [],
      pages: [],
      syncLog: {entries: [{at: 'now', page: 5, lost: [], found: []}], droppedCount: 0},
    }) as any;
    expect(report.pageNumbering).toEqual(PAGE_NUMBERING);
    expect(report.penEdits).toEqual([]);
    expect(report.pages).toEqual([]);
    expect(report.syncLog.entries[0].page).toBe(5);
  });

  it('leaves them out when they were not read', () => {
    const report = buildProblemReport(base) as any;
    expect('penEdits' in report).toBe(false);
    expect('pages' in report).toBe(false);
  });
});
