import {rectHeight, rectWidth} from '../../geometry';
import {headingLevelOf} from '../../headingText';
import {newTextboxStyle, type NewTextboxStyle} from '../../importSettings';
import {isSupportedEditMarkerElement} from '../../markerStrokes';
import type {EditMarkerApplyPlan, TextMutationPlan} from '../../markerTypes';
import {isOwnTitle} from '../../noteTitlesPlan';
import {SPLIT_SIGN, splitParagraphParts} from '../../paragraphMarks';
import {placeGapParagraphs, planReflow, type ReflowEvent, type ReflowItem} from '../../penEditCaret';
import {shiftRect} from '../../penEditMatching';
import type {PenEditEntry} from '../../penEditModel';
import {penEditElementNums} from '../../penEditResolve';
import {isPenEditElement} from '../../penEditTags';
import {isNormalTextElement} from '../../textboxEditPlan';
import {textboxStyle, type StyledTextboxInsert} from '../../textboxInsert';
import type {Rect} from '../../textboxModel';
import {withStaleTitles, type ElementAt, type NoteEdit, type TextboxUpdate} from '../edit';
import type {NotePage} from '../model';
import type {PlanContext} from './pageCheck';

/**
 * Applying and dropping what the Review found, as one edit of the note (technical-design-manuscript.md
 * §4.5, technical-design-pen-edits-2.md §7). Apply: the textboxes' new text and height, paragraph
 * breaks and new paragraphs, the paragraphs below pushed down, the marks and the applied pen edits
 * gone. Drop: only the marks and tagged texts go; no textbox changes. Pure.
 */

/** Of the note only the pages the plans are about; `measureHeight` as the marks were measured. */
export type MarksContext = Pick<PlanContext, 'pages' | 'settings' | 'measureHeight'> & {
  /** The pen edits the change is about, as the plugin has them. */
  penEntries: PenEditEntry[];
};

export type MarksPlan = {
  edit: NoteEdit;
  /** How many paragraphs move down to make room. */
  moved: number;
};

/** What one page's plan makes different. */
type PageChange = {update: TextboxUpdate[]; remove: ElementAt[]; add: StyledTextboxInsert[]; moved: number};

export async function marksEdit(context: MarksContext, plans: EditMarkerApplyPlan[]): Promise<MarksPlan> {
  const {pages, settings, penEntries} = context;
  const changes: Array<PageChange & {page: number}> = [];
  // Every page is checked before anything is measured or written.
  plans.forEach(plan => checkTexts(pages.get(plan.page) ?? [], plan));
  for (const plan of plans) {
    changes.push({page: plan.page, ...(await planPage(context, plan))});
  }
  const add = new Map(changes.filter(change => change.add.length > 0).map(change => [change.page, change.add]));
  const edit: NoteEdit = {
    reason: 'applying edit markers',
    insert: {at: pages.size, count: 0},
    append: 0,
    add,
    update: changes.flatMap(change => change.update),
    remove: changes.flatMap(change => change.remove),
    emptied: [],
    backup: {
      pages: plans.map(plan => plan.page),
      titles: [],
      marks: {count: plans.reduce((sum, plan) => sum + plan.changes.length, 0), penEditIds: penEntries.map(entry => entry.id)},
    },
    own: null,
  };
  const moved = changes.reduce((sum, change) => sum + change.moved, 0);
  const titled = plans.map(plan => plan.page).filter(page => needsTitles(pages.get(page) ?? [], edit, page));
  if (titled.length === 0) {
    return {edit, moved};
  }
  const {titleLevels, defaultHeadingLevel: defaultLevel} = settings.outline;
  const changed = plans.flatMap(({page, textMutations}) => textMutations.map(({numInPage, originalText: text}) => ({page, numInPage, text})));
  return {edit: withStaleTitles({...edit, own: {pages: titled, link: null}}, pages, changed, {titleLevels, defaultLevel}), moved};
}

/** Titles follow their headings: on a page with titles of ours, and where a heading is written. */
function needsTitles(elements: NotePage, {add, update}: NoteEdit, page: number): boolean {
  const written = [
    ...(add.get(page) ?? []).map(insert => insert.text),
    ...update.filter(item => item.page === page).map(item => item.to.textBox.textContentFull ?? ''),
  ];
  return elements.some(isOwnTitle) || written.some(text => headingLevelOf(text) > 0);
}

/** The page's textboxes must be as the preview read them. */
function checkTexts(elements: NotePage, {textMutations}: EditMarkerApplyPlan): void {
  const texts = new Map(elements.filter(isNormalTextElement).map(element => [element.numInPage, element.textBox.textContentFull || '']));
  textMutations.forEach(({numInPage, originalText}) => {
    if (!texts.has(numInPage)) {
      throw new Error(`Textbox ${numInPage} is no longer available. Refresh the preview and try again.`);
    }
    if (texts.get(numInPage) !== originalText) {
      throw new Error(`Textbox ${numInPage} changed after preview. Refresh the review before applying.`);
    }
  });
}

type NewParagraph = {
  key: string;
  group: string;
  text: string;
  left: number;
  width: number;
  style: NewTextboxStyle;
  above: Rect | null;
  below: Rect | null;
};

/** The plan's insertions in the gaps between paragraphs, and the parts of split ones below them. */
function newParagraphs(
  {insertions}: EditMarkerApplyPlan,
  mutations: TextMutationPlan[],
  tails: Map<number, string[]>,
  rects: Rect[],
  styles: Parameters<typeof newTextboxStyle>[0],
): NewParagraph[] {
  const textboxBelow = (rect: Rect): Rect | null =>
    rects
      .filter(other => other.top >= rect.bottom - 2 && Math.min(other.right, rect.right) > Math.max(other.left, rect.left))
      .sort((left, right) => left.top - right.top)[0] ?? null;
  return [
    ...insertions.map(insertion => ({
      key: `new:${insertion.penEditId}`,
      group: `${insertion.aboveRect?.bottom ?? 'top'}:${insertion.belowRect?.top ?? 'end'}:${insertion.left}`,
      text: insertion.text,
      left: insertion.left,
      width: insertion.width,
      style: insertion.style,
      above: insertion.aboveRect,
      below: insertion.belowRect,
    })),
    // A part after a paragraph break is a new textbox: its own look, not the split one's (a heading's).
    ...mutations.flatMap(mutation =>
      (tails.get(mutation.numInPage) ?? []).map((text, index) => ({
        key: `split:${mutation.numInPage}:${index}`,
        group: `split:${mutation.numInPage}`,
        text,
        left: mutation.textRect.left,
        width: rectWidth(mutation.textRect),
        style: newTextboxStyle(styles, text),
        above: mutation.nextTextRect,
        below: textboxBelow(mutation.textRect),
      })),
    ),
  ];
}

async function planPage(context: MarksContext, plan: EditMarkerApplyPlan): Promise<PageChange> {
  const {page} = plan;
  const elements = context.pages.get(page) ?? [];
  const textboxes = elements.filter(isNormalTextElement);
  const height = (text: string, width: number, fontSize: number, fontPath: string | null | undefined) =>
    context.measureHeight(text, width, fontSize, fontPath || undefined, undefined);

  // Paragraph breaks: a textbox's new text is cut at the split signs; the first part stays,
  // every further part becomes a new paragraph right below it (technical-design-paragraph-marks.md).
  const tails = new Map<number, string[]>();
  const mutations: TextMutationPlan[] = await Promise.all(
    plan.textMutations.map(async mutation => {
      let {nextText} = mutation;
      if (nextText.includes(SPLIT_SIGN)) {
        const [head = '', ...tail] = splitParagraphParts(nextText);
        tails.set(mutation.numInPage, tail);
        nextText = head;
      }
      const {textRect, fontSize, fontPath} = mutation;
      const bottom = textRect.top + (await height(nextText, rectWidth(textRect), fontSize, fontPath));
      return {...mutation, nextText, nextTextRect: {...textRect, bottom}};
    }),
  );
  const added = await Promise.all(
    newParagraphs(plan, mutations, tails, textboxes.map(textbox => textbox.textBox.textRect), context.settings.import.structure).map(
      async paragraph => ({...paragraph, height: await height(paragraph.text, paragraph.width, paragraph.style.fontSize, paragraph.style.fontPath)}),
    ),
  );
  const placed = placeGapParagraphs(added);

  // Paragraphs that got longer, and new paragraphs, push the paragraphs below them down.
  const growth: ReflowEvent[] = mutations.map(({textRect, nextTextRect, numInPage}) => ({
    y: textRect.bottom,
    left: textRect.left,
    right: textRect.right,
    delta: rectHeight(nextTextRect) - rectHeight(textRect),
    sourceKeys: [`n:${numInPage}`],
  }));
  const items: ReflowItem[] = [
    ...textboxes.map(textbox => ({key: `n:${textbox.numInPage}`, rect: textbox.textBox.textRect})),
    ...[...placed.rects].map(([key, rect]) => ({key, rect})),
  ];
  const shifts = planReflow(items, [...growth, ...placed.events]);

  const byNum = new Map(mutations.map(mutation => [mutation.numInPage, mutation]));
  const update = textboxes.flatMap((element): TextboxUpdate[] => {
    const dy = shifts.get(`n:${element.numInPage}`) ?? 0;
    const mutation = byNum.get(element.numInPage);
    if (mutation) {
      const textBox = {textContentFull: mutation.nextText, textRect: shiftRect(mutation.nextTextRect, 0, dy)};
      return mutation.nextText.length > 0 ? [{page, element, to: {userData: null, textBox}}] : [];
    }
    return dy > 0 ? [{page, element, to: {userData: null, textBox: {textRect: shiftRect(element.textBox.textRect, 0, dy)}}}] : [];
  });
  const gone = new Set([
    ...plan.recognizedMarkerNums,
    ...mutations.filter(mutation => mutation.nextText.length === 0).map(mutation => mutation.numInPage),
    ...penEditElementNums(plan.penEditIds, context.penEntries, elements),
  ]);
  return {
    update,
    remove: elements.filter(element => gone.has(element.numInPage)).map(element => ({page, element})),
    add: added.map(({key, text, style}) => ({
      text,
      rect: shiftRect(placed.rects.get(key) as Rect, 0, shifts.get(key) ?? 0),
      style: textboxStyle(style),
    })),
    moved: [...shifts.keys()].filter(key => key.startsWith('n:')).length,
  };
}

export type DropPlan = {
  edit: NoteEdit;
  /** The plain marks' strokes that go, of those asked for. */
  strokes: number;
};

/**
 * Takes marks and tagged texts off a page: always a tagged text's badges and numbers and its mark (a
 * strike left behind would read as a delete next time); with `eraseHandwriting` its handwriting too,
 * and then a backup holds it. Of `markerNums` only strokes still there under a unique number.
 */
export function dropEdit(
  {pages, penEntries}: Pick<MarksContext, 'pages' | 'penEntries'>,
  page: number,
  markerNums: number[],
  eraseHandwriting: boolean,
): DropPlan {
  const elements = pages.get(page) ?? [];
  const strokes = elements.filter(
    element =>
      markerNums.includes(element.numInPage) &&
      elements.filter(other => other.numInPage === element.numInPage).length === 1 &&
      isSupportedEditMarkerElement(element) &&
      !isPenEditElement(element),
  );
  const penEditIds = penEntries.map(entry => entry.id);
  const tagged = new Set(penEditElementNums(penEditIds, penEntries, elements, {handwriting: eraseHandwriting, replaceMark: true}));
  const remove = elements.filter(element => strokes.includes(element) || tagged.has(element.numInPage));
  return {
    strokes: strokes.length,
    edit: {
      reason: 'dropping changes',
      insert: {at: pages.size, count: 0},
      append: 0,
      add: new Map(),
      update: [],
      remove: remove.map(element => ({page, element})),
      emptied: [],
      backup: {pages: eraseHandwriting && penEditIds.length > 0 ? [page] : [], titles: [], marks: {count: 0, penEditIds}},
      own: null,
    },
  };
}
