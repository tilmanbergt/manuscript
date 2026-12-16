import * as fs from 'fs';
import * as path from 'path';
import {analyzeMarkerPage} from '../../src/actions/markerPageAnalysis';
import type {EditMarkerPreview} from '../../src/domain/markerTypes';
import {changeLabel, changeLine} from '../../src/domain/marks/kinds';
import {NOTE_PATH, servePage} from './golden/host';
import {GOLDEN_PAGES} from './golden/pages';

/**
 * The golden record (technical-design-mark-dialogue.md §3): for every page below, the changes and
 * the To decide items the review gives, recorded in `golden/<page>.json`. Moving the mark logic
 * must give the same lists, except where a step's commit names an intended change.
 *
 * Record again (only for an intended change, listed in the commit):
 *   GOLDEN_UPDATE=1 npx jest __tests__/marks/golden.test.ts
 */

jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/supernote/noteElements', () => require('./golden/host').noteElementsMock);
jest.mock('../../src/supernote/textboxMetrics', () => require('./golden/host').textboxMetricsMock);
jest.mock('../../src/storage/penEditStore', () => require('./golden/host').penEditStoreMock);
jest.mock('../../src/storage/ignoredMarks', () => ({readIgnoredMarks: async () => [], rememberIgnored: async () => undefined}));
jest.mock('../../src/utils/editMarkerLog', () => ({logEditMarker: () => undefined, markerDiagnostics: {clear: () => undefined}}));
jest.mock('../../src/actions/bracketSettle', () => ({settleBrackets: async () => false}));
jest.mock('../../src/actions/hostWork', () => ({hostWorkNow: () => ({job: null, jobMs: null, queued: 0})}));

const GOLDEN_DIR = path.join(__dirname, 'golden');
const UPDATE = process.env.GOLDEN_UPDATE === '1';

/** Drops undefined fields, so a record reads the same whatever optional fields the code leaves out. */
function clean<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

/** Segments as one text: new text in [+ ], text still waiting in [~ ]. */
function segmentText(segments: Array<{text: string; style?: string}>): string {
  return segments
    .map(segment => (segment.style === 'inserted' ? `[+${segment.text}]` : segment.style === 'muted' ? `[~${segment.text}]` : segment.text))
    .join('');
}

/**
 * The review's contract for a page (technical-design-consolidation-package-3.md §5, C2 step 1):
 * each change as the page view and the panel see it, the paragraphs as they will read, the new
 * paragraphs, the joins, To decide and the apply plan.
 */
function record(preview: EditMarkerPreview) {
  const numOf = new Map((preview.base?.textboxes ?? []).map(textbox => [textbox.uuid, textbox.numInPage]));
  const plan = preview.applyPlan;
  return clean({
    changes: preview.changes
      .map(change => ({
        kind: change.kind,
        label: changeLabel(change),
        says: changeLine(change) ?? undefined,
        textbox: change.numInPage,
        line: change.lineIndex,
        textStart: change.textStart,
        strokes: change.strokes,
        penEdit: change.owner?.number,
        penStatus: change.penStatus,
        insertMode: change.insertMode,
        uncertain: change.uncertain,
        punct: change.punct,
        swap: change.swap ? {zones: change.swap.zones, capsAvailable: change.swap.capsAvailable} : undefined,
        closeUp: change.closeUp ? {gapStart: change.closeUp.gapStart, gapEnd: change.closeUp.gapEnd} : undefined,
        join: change.join ? {below: change.join.belowNumInPage} : undefined,
        insideSwap: change.insideSwap ? true : undefined,
      }))
      // By place, so the record doesn't depend on the order the assembly builds them in.
      .sort((a, b) => a.textbox - b.textbox || a.textStart - b.textStart || a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label)),
    results: Object.entries(preview.results)
      .map(([uuid, result]) => ({textbox: numOf.get(uuid), text: segmentText(result.segments), changes: result.changes}))
      .sort((a, b) => (a.textbox ?? 0) - (b.textbox ?? 0)),
    newParagraphs: (preview.newParagraphs ?? []).map(draft => ({
      text: segmentText(draft.segments),
      above: draft.aboveNumInPage,
      below: draft.belowNumInPage,
      left: draft.left,
      width: draft.width,
      top: draft.top,
    })),
    joins: (preview.joins ?? []).map(join => ({upper: numOf.get(join.upperUuid), lower: numOf.get(join.lowerUuid), removeHyphen: join.removeHyphen})),
    toDecide: preview.toDecide.map(item => ({
      kind: item.kind,
      summary: item.summary,
      reason: item.reason,
      penEdit: item.number ?? undefined,
      strokes: item.strokeNums,
      removable: item.removableNums,
      words: item.words || undefined,
      readings: item.readings.length > 0 ? item.readings.map(reading => reading.kind) : undefined,
      guess: item.guess ? [item.guess.numInPage, item.guess.start, item.guess.end] : undefined,
      canPlaceHere: item.canPlaceHere,
    })),
    applyPlan: plan
      ? {
          changes: plan.changes.length,
          strokes: [...plan.recognizedMarkerNums].sort((a, b) => a - b),
          penEdits: plan.penEditIds.length,
          after: plan.textMutations.map(mutation => ({textbox: mutation.numInPage, text: mutation.nextText})),
          newParagraphs: plan.insertions.map(insertion => ({
            text: insertion.text,
            left: insertion.left,
            width: insertion.width,
            above: insertion.aboveRect,
            below: insertion.belowRect,
          })),
        }
      : null,
    pendingCount: preview.pendingCount,
    fontWarning: preview.fontWarning,
    canApply: preview.canApply,
  });
}

describe('golden record of the review', () => {
  it('has one record per page and no record without a page', () => {
    const names = GOLDEN_PAGES.map(page => page.name);
    expect(new Set(names).size).toBe(names.length);
    if (!UPDATE) {
      const files = fs.readdirSync(GOLDEN_DIR).filter(file => file.endsWith('.json'));
      expect(files.map(file => file.replace(/\.json$/, '')).sort()).toEqual([...names].sort());
    }
  });

  it.each(GOLDEN_PAGES.map(page => [page.name, page] as const))('%s', async (name, page) => {
    servePage(page);
    const actual = {about: page.about, ...record(await analyzeMarkerPage(NOTE_PATH, 0))};
    const file = path.join(GOLDEN_DIR, `${name}.json`);
    if (UPDATE) {
      fs.writeFileSync(file, `${JSON.stringify(actual, null, 2)}\n`);
      return;
    }
    expect(actual).toEqual(JSON.parse(fs.readFileSync(file, 'utf8')));
  });
});
