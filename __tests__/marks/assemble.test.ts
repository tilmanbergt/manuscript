import {SPLIT_SIGN} from '../../src/domain/paragraphMarks';
import {DEFAULT_TEXTBOX_IMPORT_SETTINGS} from '../../src/domain/importSettings';
import {assembleMarkerPreview} from '../../src/domain/marks/assemble';
import {penOperationStatus} from '../../src/domain/marks/kinds/common';
import type {Change, EditMarkerPreview, MarkerPreviewBase, PenTextState} from '../../src/domain/markerTypes';
import {changeLabel} from '../../src/domain/marks/kinds';

const TEXT = 'This can feel humble, but not because';

const textbox = {
  uuid: 'tb',
  numInPage: 2,
  layerNum: 0,
  originalText: TEXT,
  textRect: {left: 144, top: 155, right: 1248, bottom: 372},
  fontSize: 36,
  fontPath: null,
  textAlign: 0,
  textBold: 0,
  textItalics: 0,
  textFrameWidthType: 0,
  textFrameStyle: 0,
  textEditable: 0,
};

/** A strike over [start, end) in textbox 2; with an owner, a replacement by its text. */
const change = (id: string, start: number, end: number, extra: Partial<Change> = {}): Change => ({
  id,
  kind: extra.owner ? 'replace' : 'delete',
  uuid: 'tb',
  numInPage: 2,
  lineIndex: 0,
  range: {kind: extra.owner ? 'replace' : 'delete', start, end},
  strokes: [4],
  ...extra,
});

/** A pen edit's text put in at a caret at `offset`. */
const insertion = (penEditId: string, number: number, offset: number, insertMode: Change['insertMode']): Change => ({
  ...change(`insert:${penEditId}`, offset, offset, {strokes: []}),
  kind: 'insert',
  range: {kind: 'replace', start: offset, end: offset},
  owner: {penEditId, number},
  insertMode,
});

const replaceChange = change('r', 14, 21, {owner: {penEditId: 'pe1', number: 1}, strokes: [4, 5, 6]});

const base = (overrides: Partial<MarkerPreviewBase> = {}): MarkerPreviewBase => ({
  notePath: '/n.note',
  page: 17,
  changes: [replaceChange],
  toDecide: [],
  markPoints: {},
  textboxes: [textbox],
  insertions: [],
  penEdits: [{id: 'pe1', kind: 'replacement', number: 1, pictureUri: null}],
  penStates: {},
  ...overrides,
});

const state = (overrides: Partial<PenTextState> = {}): PenTextState => ({
  status: 'done',
  text: 'proud',
  correctedText: null,
  edges: null,
  ...overrides,
});

/** A changed paragraph as it will read: new text in [+ ], text still waiting in [~ ]. */
function resultText(preview: EditMarkerPreview, uuid: string): string {
  return (preview.results[uuid]?.segments ?? [])
    .map(segment => (segment.style === 'inserted' ? `[+${segment.text}]` : segment.style === 'muted' ? `[~${segment.text}]` : segment.text))
    .join('');
}

describe('penOperationStatus', () => {
  it('follows recognition and correction', () => {
    expect(penOperationStatus(undefined)).toBe('recognizing');
    expect(penOperationStatus(state({status: 'waiting', text: ''}))).toBe('recognizing');
    expect(penOperationStatus(state())).toBe('ready');
    expect(penOperationStatus(state({text: ' '}))).toBe('empty');
    expect(penOperationStatus(state({status: 'failed', text: ''}))).toBe('failed');
    expect(penOperationStatus(state({status: 'failed', correctedText: 'fixed'}))).toBe('ready');
  });
});

describe('assembleMarkerPreview', () => {
  it('shows a placeholder and applies nothing while a replacement is recognized', () => {
    const preview = assembleMarkerPreview(base(), {pe1: state({status: 'recognizing', text: ''})});
    expect(preview.changes[0].penStatus).toBe('recognizing');
    expect(changeLabel(preview.changes[0])).toBe('Replace 1');
    expect(resultText(preview, 'tb')).toBe('This can feel [~‹replacement 1 being recognized…›] but not because');
    expect(preview.applyPlan).toBeNull();
    expect(preview.pendingCount).toBe(1);
  });

  it('applies a recognized replacement and removes its mark', () => {
    const preview = assembleMarkerPreview(base(), {pe1: state()});
    expect(preview.applyPlan?.textMutations[0].nextText).toBe('This can feel proud but not because');
    expect(preview.applyPlan?.recognizedMarkerNums).toEqual([4, 5, 6]);
    expect(preview.applyPlan?.penEditIds).toEqual(['pe1']);
    expect(resultText(preview, 'tb')).toContain('[+proud');
  });

  it('takes the correction over the recognized text', () => {
    const preview = assembleMarkerPreview(base(), {pe1: state({correctedText: 'modest,'})});
    expect(preview.applyPlan?.textMutations[0].nextText).toBe('This can feel modest, but not because');
  });

  it('keeps a replacement without text and its marks for later, but applies the rest', () => {
    const preview = assembleMarkerPreview(base({changes: [replaceChange, change('d', 26, 29, {strokes: [9]})]}), {
      pe1: state({status: 'failed', text: ''}),
    });
    expect(preview.applyPlan?.textMutations[0].nextText).toBe('This can feel humble, but because');
    expect(preview.applyPlan?.recognizedMarkerNums).toEqual([9]);
    expect(preview.applyPlan?.penEditIds).toEqual([]);
    expect(preview.pendingCount).toBe(1);
  });

  it('adds a ready gap insertion as a new paragraph', () => {
    const insertionBase = base({
      changes: [],
      textboxes: [],
      insertions: [
        {
          penEditId: 'pe2',
          number: 2,
          left: 144,
          width: 1104,
          styles: DEFAULT_TEXTBOX_IMPORT_SETTINGS.structure,
          aboveNumInPage: 2,
          belowNumInPage: 17,
          aboveRect: {left: 144, top: 155, right: 1248, bottom: 372},
          belowRect: {left: 144, top: 400, right: 1248, bottom: 500},
        },
      ],
      penEdits: [{id: 'pe2', kind: 'insertion', number: 2, pictureUri: null}],
    });
    const waiting = assembleMarkerPreview(insertionBase, {});
    expect(waiting.changes[0]).toMatchObject({kind: 'newParagraph', penStatus: 'recognizing'});
    expect(changeLabel(waiting.changes[0])).toBe('New paragraph 2');
    expect(waiting.newParagraphs?.[0]).toMatchObject({aboveNumInPage: 2, segments: [{style: 'muted'}]});
    expect(waiting.applyPlan).toBeNull();

    const ready = assembleMarkerPreview(insertionBase, {pe2: state({text: 'A new thought.'})});
    expect(ready.applyPlan?.insertions).toEqual([
      expect.objectContaining({penEditId: 'pe2', text: 'A new thought.', aboveRect: insertionBase.insertions[0].aboveRect}),
    ]);
    expect(ready.applyPlan?.textMutations).toEqual([]);
  });

  it('puts a caret insertion into the paragraph with the spaces it needs', () => {
    // Caret after "humble," (offset 21): the text goes in before " but".
    const caretChange = insertion('pe3', 3, 21, 'betweenWords');
    const caretBase = base({changes: [caretChange], penEdits: [{id: 'pe3', kind: 'insertion', number: 3, pictureUri: null}]});

    const waiting = assembleMarkerPreview(caretBase, {});
    expect(waiting.applyPlan).toBeNull();
    expect(resultText(waiting, 'tb')).toContain('[~');

    const ready = assembleMarkerPreview(caretBase, {pe3: state({text: 'even proud'})});
    expect(ready.applyPlan?.textMutations[0].nextText).toBe('This can feel humble, even proud but not because');
    expect(ready.applyPlan?.penEditIds).toEqual(['pe3']);
    expect(ready.changes[0]).toMatchObject({replacementText: 'even proud', penStatus: 'ready'});
  });

  it('puts a caret insertion inside a word as written', () => {
    const inWord = insertion('pe4', 4, 18, 'inWord');
    const ready = assembleMarkerPreview(base({changes: [inWord]}), {pe4: state({text: 'b'})});
    expect(ready.applyPlan?.textMutations[0].nextText).toBe('This can feel humbble, but not because');
  });

  it('makes a paragraph break on its own a split sign, shown as a paragraph end', () => {
    const split: Change = {...change('split:m', 22, 22, {strokes: [41]}), kind: 'split', range: {kind: 'replace', start: 22, end: 22}};
    const preview = assembleMarkerPreview(base({changes: [split]}), {});
    expect(preview.applyPlan?.textMutations[0].nextText).toBe(`This can feel humble, ${SPLIT_SIGN}but not because`);
    expect(preview.applyPlan?.recognizedMarkerNums).toEqual([41]);
    expect(resultText(preview, 'tb')).toContain('¶');
  });

  it('puts an insertion at a paragraph caret between two split signs', () => {
    const caret = insertion('pe9', 9, 22, 'paragraph');
    const ready = assembleMarkerPreview(base({changes: [caret]}), {pe9: state({text: 'A new thought.'})});
    expect(ready.applyPlan?.textMutations[0].nextText).toBe(
      `This can feel humble, ${SPLIT_SIGN}A new thought.${SPLIT_SIGN}but not because`,
    );
    const waiting = assembleMarkerPreview(base({changes: [caret]}), {});
    expect(waiting.applyPlan).toBeNull();
  });

  it('hides an unclear mark whose strokes a change took along, but keeps pen edits', () => {
    const item = (key: string, kind: 'unclear' | 'placeOpen', strokeNums?: number[]) => ({
      kind,
      key,
      summary: '',
      reason: 'too short',
      rect: null,
      strokes: [],
      words: '',
      readings: [],
      guess: null,
      ...(strokeNums ? {strokeNums} : {penEditId: key}),
    });
    const preview = assembleMarkerPreview(
      base({toDecide: [item('v', 'unclear', [5]), item('x', 'unclear', [30]), item('pe9', 'placeOpen')]}),
      {pe1: state()},
    );
    expect(preview.toDecide.map(entry => entry.key)).toEqual(['x', 'pe9']);
  });

  it('gives tagged text waiting for its place its text as it reads now: corrected, or still being read', () => {
    const waiting = (key: string) => ({kind: 'noMark' as const, key, summary: '', reason: '', rect: null, strokes: [], words: '', readings: [], guess: null, penEditId: key});
    const preview = assembleMarkerPreview(base({toDecide: [waiting('pe1'), waiting('pe2'), {...waiting('x'), penEditId: undefined}]}), {
      pe1: state({correctedText: ' softly and slowly '}),
      pe2: state({status: 'recognizing', text: ''}),
    });
    expect(preview.toDecide.map(entry => entry.newText)).toEqual([
      {status: 'ready', text: 'softly and slowly'},
      {status: 'recognizing', text: ''},
      undefined,
    ]);
  });
});

describe('swaps and spaces in the assembly', () => {
  // TEXT = 'This can feel humble, but not because'
  // "can feel" (5–13) ⇄ "humble," (14–21): A = "can feel", B = "humble,".
  const swapChange: Change = {
    ...change('swap:s', 5, 21, {strokes: [9]}),
    kind: 'swap',
    range: {kind: 'replace', start: 5, end: 21, replacementText: ''},
    swap: {zones: {a0: 5, a1: 13, b0: 14, b1: 21}, fixCase: true, capsAvailable: false},
  };
  const textOf = (preview: ReturnType<typeof assembleMarkerPreview>) =>
    preview.applyPlan?.textMutations[0]?.nextText;

  it('swaps on its own, punctuation staying in its slot', () => {
    const preview = assembleMarkerPreview(base({changes: [swapChange], penEdits: []}), {});
    expect(textOf(preview)).toBe('This humble can feel, but not because');
    expect(preview.changes[0].kind).toBe('swap');
    expect(preview.applyPlan?.recognizedMarkerNums).toEqual([9]);
  });

  it('makes a delete inside a part first, and marks it as inside the swap', () => {
    const deleteFeel = change('d', 9, 13, {strokes: [7]});
    const preview = assembleMarkerPreview(base({changes: [deleteFeel, swapChange], penEdits: []}), {});
    expect(textOf(preview)).toBe('This humble can, but not because');
    expect(preview.changes.find(op => op.id === 'd')?.insideSwap).toBe('swap:s');
    expect(preview.applyPlan?.recognizedMarkerNums.sort()).toEqual([7, 9]);
  });

  it('waits for a replacement inside it that is being recognized, then swaps with it', () => {
    const replaceHumble = change('r', 14, 20, {owner: {penEditId: 'pe1', number: 1}, strokes: [4]});
    const waiting = assembleMarkerPreview(base({changes: [replaceHumble, swapChange]}), {});
    expect(waiting.changes.find(op => op.kind === 'swap')?.swap?.waitingFor).toEqual(['r']);
    expect(waiting.applyPlan).toBeNull();
    const ready = assembleMarkerPreview(base({changes: [replaceHumble, swapChange]}), {pe1: state()});
    expect(textOf(ready)).toBe('This proud can feel, but not because');
  });

  it('reports a conflict under Ignored and keeps the other change', () => {
    const crossing = change('x', 10, 18, {strokes: [7]});
    const preview = assembleMarkerPreview(base({changes: [crossing, swapChange], penEdits: []}), {});
    expect(preview.changes.map(op => op.kind)).toEqual(['delete']);
    expect(preview.toDecide[0].reason).toContain('reaches over an edge');
    expect(preview.toDecide[0].removableNums).toEqual([9]);
    expect(preview.toDecide[0].kind).toBe('unclear');
  });

  it('puts a space in at its place', () => {
    const space: Change = {...change('space:c', 4, 4, {strokes: [3]}), kind: 'space', range: {kind: 'replace', start: 4, end: 4, replacementText: ' '}};
    const preview = assembleMarkerPreview(
      base({changes: [space], penEdits: [], textboxes: [{...textbox, originalText: 'Thiscan go'}]}),
      {},
    );
    expect(textOf(preview)).toBe('This can go');
  });

  it('moves the capital when asked, by the review choice', () => {
    const capital: Change = {
      ...swapChange,
      range: {kind: 'replace', start: 0, end: 8, replacementText: ''},
      swap: {zones: {a0: 0, a1: 4, b0: 5, b1: 8}, fixCase: true, capsAvailable: false},
    };
    const preview = assembleMarkerPreview(base({changes: [capital], penEdits: []}), {});
    expect(textOf(preview)?.startsWith('Can this feel')).toBe(true);
    expect(preview.changes[0].swap?.capsAvailable).toBe(true);
    const off = assembleMarkerPreview(base({changes: [capital], penEdits: []}), {}, null, {}, {'swap:s': {fixCase: false}});
    expect(textOf(off)?.startsWith('can This feel')).toBe(true);
  });

  it('moves its three edges: start of A, where the parts meet, end of B', () => {
    const swap = assembleMarkerPreview(base({changes: [swapChange], penEdits: []}), {});
    expect(swap.changes[0].edgeView?.edges.map(edge => edge.label)).toEqual(['Start of A', 'A | B', 'End of B']);
    // "can feel" ⇄ "humble," → one more word in A: "This can feel humble" stays, the meeting point
    // moves left to "can" ⇄ "feel humble,".
    const nudged = assembleMarkerPreview(base({changes: [swapChange], penEdits: []}), {}, null, {'swap:s': [0, -5, 0]});
    expect(textOf(nudged)).toBe('This feel humble can, but not because');
    expect(nudged.changes[0].swap?.zones).toEqual({a0: 5, a1: 8, b0: 9, b1: 21});
  });

  it('shows the swapped parts in bold', () => {
    const plain: Change = {...swapChange, swap: {zones: {a0: 5, a1: 8, b0: 9, b1: 13}, fixCase: false, capsAvailable: false}};
    const preview = assembleMarkerPreview(base({changes: [plain], penEdits: []}), {});
    expect(changeLabel(preview.changes[0])).toBe('Swap');
    expect(resultText(preview, 'tb')).toBe('This [+feel can] humble, but not because');
  });
});

describe('reading order', () => {
  it('lists changes in reading order, also when they come out of order', () => {
    const preview = assembleMarkerPreview(
      base({changes: [change('late', 26, 29, {strokes: [9]}), change('early', 5, 8, {strokes: [8]})], penEdits: []}),
      {},
    );
    expect(preview.changes.map(item => item.id)).toEqual(['early', 'late']);
  });

  it('puts a new paragraph right after the textbox above it', () => {
    const second = {...textbox, uuid: 'tb2', numInPage: 5, textRect: {left: 144, top: 600, right: 1248, bottom: 700}};
    const preview = assembleMarkerPreview(
      base({
        changes: [
          change('below', 0, 4, {uuid: 'tb2', numInPage: 5, strokes: [11]}),
          change('above', 5, 8, {strokes: [8]}),
        ],
        textboxes: [textbox, second],
        insertions: [
          {
            penEditId: 'pe2',
            number: 2,
            left: 144,
            width: 1104,
            styles: DEFAULT_TEXTBOX_IMPORT_SETTINGS.structure,
            aboveNumInPage: 2,
            belowNumInPage: 5,
            aboveRect: textbox.textRect,
            belowRect: second.textRect,
          },
        ],
        penEdits: [{id: 'pe2', kind: 'insertion', number: 2, pictureUri: null}],
      }),
      {pe2: state({text: 'A new thought.'})},
    );
    expect(preview.changes.map(changeLabel)).toEqual(['Delete', 'New paragraph 2', 'Delete']);
    expect(preview.newParagraphs?.[0].segments).toEqual([{text: 'A new thought.', style: 'inserted'}]);
  });
});
