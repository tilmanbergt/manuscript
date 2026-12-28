import {dropChange, type DropItem} from '../../src/actions/editMarkerDrop';
import {marksChange} from '../../src/actions/markerApply';
import {writeChange, type NoteChange} from '../../src/actions/note/changeNote';
import type {EditMarkerApplyPlan, EditMarkerPreview, InsertionPlan, ReviewChange, TextMutationPlan} from '../../src/domain/markerTypes';
import {newTextboxStyle} from '../../src/domain/importSettings';
import {elementRect} from '../../src/supernote/elementRect';
import {originalIdOf, type PenEditEntry, type PenEditIndex} from '../../src/domain/penEditModel';
import {penEditUserData, type PenEditRole} from '../../src/domain/penEditTags';
import {changePenEditIndex, readPenEditIndex} from '../../src/storage/penEditStore';
import {getSettings} from '../../src/storage/settingsFile';
import {withBackup} from '../../src/domain/userMessage';
import {box, NOTE_PATH, state, stroke, type FakeElement} from './fakeNote';
import {withTitle, type ExampleNote} from './exampleNotes';

/**
 * Apply and Drop as the Review starts them, on the fake note: what its reading of a page found is
 * given here in words ("this text becomes that"), so the recordings are about the writing only.
 */

const PEN_IDS = {between: 'pe-20260101-100000-001', instead: 'pe-20260101-100000-002', loose: 'pe-20260101-100000-003'};
export type PenName = keyof typeof PEN_IDS;

/** A tagged text's own elements: its badge, number, handwriting, and its mark with the ring and number there. */
function tagged(name: PenName, left: number, top: number, mark: {left: number; top: number} | null): FakeElement[] {
  const part = (role: PenEditRole) => penEditUserData(PEN_IDS[name], role);
  return [
    stroke(left, top, 200, 50, part('stroke')),
    stroke(left + 210, top, 60, 50, part('stroke')),
    {...stroke(left - 40, top, 30, 30, part('snippet')), type: 700},
    box('1', top, {left: left - 40, height: 30, size: 20, tag: part('snippetnum')}),
    ...(mark ? [stroke(mark.left, mark.top, 40, 30, part('mark')), {...stroke(mark.left + 40, mark.top, 30, 30, part('markring')), type: 700}] : []),
  ];
}

/** Marks on two pages: paragraphs in a column, plain strokes on them, three tagged texts. */
export const markedPages = (): ExampleNote => ({
  pages: [
    [
      ...withTitle(box('# Marks', 100, {bold: 1, size: 48}), 1),
      box('One two three four.', 300),
      stroke(300, 320, 80, 6),
      box('Second paragraph.', 420),
      stroke(100, 440, 400, 8),
      box('Third paragraph.', 540),
      box('Beside it.', 540, {left: 1310}),
      ...tagged('between', 300, 1200, {left: 200, top: 500}),
      ...tagged('loose', 300, 1400, null),
      stroke(900, 1700),
    ],
    [box('Another page.', 200), stroke(200, 210, 60, 8), box('Its end.', 320), ...tagged('instead', 400, 900, {left: 300, top: 220})],
  ],
});

const entry = (name: PenName, page: number, kind: PenEditEntry['kind'], mark: unknown): PenEditEntry => {
  const badge = state.pages[page].find(element => element.userData === penEditUserData(PEN_IDS[name], 'snippet')) as never;
  const iconRect = elementRect(badge)!;
  return {
    id: PEN_IDS[name],
    kind,
    notePath: NOTE_PATH,
    page,
    number: 1,
    createdAt: '2026-01-01T10:00:00.000Z',
    rect: iconRect,
    strokeRects: [],
    iconRect,
    strokesTagged: true,
    mark: mark as PenEditEntry['mark'],
    hasPicture: false,
    recognition: {status: 'done', text: 'New', error: null, ms: 1},
    correctedText: null,
    state: 'active',
    awaitingMark: null,
    edges: null,
  } as unknown as PenEditEntry;
};

const at = (left: number, top: number) => ({left, top, right: left + 40, bottom: top + 30});

/** The tagged texts of `markedPages` in the plugin's own list, as after tagging them. */
export async function tagMarkedPages(): Promise<void> {
  const entries = [
    entry('between', 0, 'insertion', {kind: 'caret', caretRect: at(200, 500), tip: {x: 220, y: 500}, direction: 'up'}),
    entry('loose', 0, 'unpaired', null),
    entry('instead', 1, 'replacement', {kind: 'replace', strikeRect: at(300, 220), modifierRects: [], numberRect: null}),
  ];
  await changePenEditIndex((index: PenEditIndex) => ({...index, entries}));
}

export async function penStates(): Promise<string[]> {
  const {index} = await readPenEditIndex();
  const names = Object.fromEntries(Object.entries(PEN_IDS).map(([name, id]) => [id, name]));
  return index.entries.map(item => `tagged text ${names[originalIdOf(item.id)]}: ${item.state}${item.dropReason ? ` (${item.dropReason})` : ''}`);
}

/** What applies on a page: texts that change, strokes that go, and new paragraphs of tagged texts. */
export type PageMarks = {
  page: number;
  texts: Record<string, string>;
  strokes?: number[];
  insert?: Array<{pen: PenName; text: string; above: string | null; below: string | null}>;
  pens?: PenName[];
};

function planOf({page, texts, strokes = [], insert = [], pens = []}: PageMarks): EditMarkerApplyPlan {
  const elements = state.pages[page];
  const boxOf = (text: string) => elements.find(element => element.textBox?.textContentFull === text)!;
  const rectOf = (text: string | null) => (text === null ? null : {...boxOf(text).textBox.textRect});
  const textMutations = Object.entries(texts).map(([text, nextText]): TextMutationPlan => {
    const {numInPage, layerNum, textBox} = boxOf(text);
    const {textContentFull: originalText, textRect, textEditable, ...style} = textBox;
    return {uuid: '', numInPage, layerNum, originalText, nextText, textRect, nextTextRect: textRect, textEditable, ...style};
  });
  return {
    notePath: NOTE_PATH,
    page,
    changes: [...textMutations.map(({numInPage}) => ({id: `c${numInPage}`})), ...insert.map(({pen}) => ({id: pen}))] as unknown as ReviewChange[],
    // The strokes by their order on the page, without the tagged ones.
    recognizedMarkerNums: elements.filter(element => element.type === 0 && !element.userData).flatMap((element, index) => (strokes.includes(index) ? [element.numInPage] : [])),
    textMutations,
    penEditIds: [...pens, ...insert.map(({pen}) => pen)].map(name => PEN_IDS[name]),
    insertions: insert.map(({pen, text, above, below}): InsertionPlan => {
      const {left, right} = rectOf(above ?? below)!;
      return {penEditId: PEN_IDS[pen], text, left, width: right - left, style: newTextboxStyle(getSettings().import.structure, text), aboveRect: rectOf(above), belowRect: rectOf(below)};
    }),
  };
}

export const marksOf = (pages: PageMarks[], leftForLater = 0): NoteChange => marksChange(pages.map(planOf), leftForLater);

const run = async (change: NoteChange): Promise<string> => {
  const {message, backupPath} = await writeChange(change);
  return withBackup(message, backupPath);
};

/** `meanwhile`: what happens on the note between the reading and Apply. */
export async function applyMarks(pages: PageMarks[], leftForLater = 0, meanwhile: () => void = () => undefined): Promise<string> {
  const change = marksOf(pages, leftForLater);
  meanwhile();
  return run(change);
}

/** Drops plain strokes (by their order on the page) and tagged texts. */
export async function dropMarks(page: number, strokes: number[], pens: PenName[], eraseHandwriting: boolean): Promise<string> {
  const nums = state.pages[page].filter(element => element.type === 0 && !element.userData).map(element => element.numInPage);
  const items: DropItem[] = [...strokes.map(index => ({markerNums: [nums[index]]})), ...pens.map(name => ({penEditId: PEN_IDS[name]}))];
  return run(dropChange({base: {notePath: NOTE_PATH, page}} as EditMarkerPreview, items, eraseHandwriting));
}
