/**
 * What a change makes different in the note (technical-design-note-model.md §7): the one language
 * between the planners (`plans/`), which work on the note in memory, and the writer
 * (`actions/note/noteWriter.ts`), which carries it out. Every textbox to change or remove is given
 * as the plan saw it, so the writer can tell whether the note still holds it. Pure.
 */
import type {BackupMarks, BackupTitle} from '../backupPayload';
import {parseBlockTag} from '../blockTag';
import type {HeadingLevel} from '../headingText';
import {covers, isOwnTitle, planTakeover, planTitles, titleRect} from '../noteTitlesPlan';
import type {OutlineBlock} from '../outlineModel';
import {isNormalTextElement} from '../textboxEditPlan';
import {textboxStyle, type StyledTextboxInsert} from '../textboxInsert';
import {ELEMENT_TYPE_LINK, MAIN_LAYER, TEXT_TYPE_NORMAL, type Rect, type TextboxData} from '../textboxModel';
import type {NoteElement, NotePage} from './model';

/** Pages by their number. */
export type NotePages = ReadonlyMap<number, NotePage>;

/** An element as the plan saw it, on its page. */
export type ElementAt = {page: number; element: NoteElement};

/** A textbox changed on its page: what it gets; the rest of it stays. */
export type TextboxUpdate = ElementAt & {to: {userData: string | null; textBox: Partial<TextboxData>}};

/** A link of ours to put on a page. */
export type NewLink = {page: number; rect: Rect; destPage: number; text: string; userData: string};

/**
 * Page numbers in `update`, `remove`, `backup` and `insert.at` are the note's before the change; in
 * `add` and `emptied` those after its pages were added; in `own` those at the end.
 */
export type NoteEdit = {
  /** For the save before the change: "Could not save the note before {reason}." */
  reason: string;
  insert: {at: number; count: number};
  /** Pages added at the note's end. */
  append: number;
  add: ReadonlyMap<number, StyledTextboxInsert[]>;
  update: TextboxUpdate[];
  remove: ElementAt[];
  /** Pages left without text, removed in the end. */
  emptied: number[];
  /** Whose textboxes go into the backup, with the NOTE titles taken over; `marks` for edits applied or dropped. */
  backup: {pages: number[]; titles: BackupTitle[]; marks?: BackupMarks};
  /** Pages whose titles are put right, and a new link; null: titles and links don't change. */
  own: {pages: number[]; link: NewLink | null} | null;
};

/** What a planner needs of a block to find its textbox. */
export type BlockAt = Pick<OutlineBlock, 'page' | 'numInPage' | 'text'>;

export function changedSinceRead(page: number, what = 'A textbox'): Error {
  return new Error(`${what} on page ${page + 1} changed since the note was read. Read it again.`);
}

/** The textbox of a block, by number and text; throws when the page holds another one there. */
export function textboxOf(pages: NotePages, {page, numInPage, text}: BlockAt): NoteElement & {textBox: TextboxData} {
  const element = (pages.get(page) ?? [])
    .filter(isNormalTextElement)
    .find(item => item.numInPage === numInPage && (item.textBox.textContentFull ?? '').trim() === text.trim());
  if (!element) {
    throw changedSinceRead(page);
  }
  return element;
}

/** A page's number after pages were inserted before it. */
export function pageAfterInsert({at, count}: NoteEdit['insert'], page: number): number {
  return page >= at ? page + count : page;
}

/** What the planner decides itself; the rest of an edit follows from its textboxes. */
type EditFrame = {
  reason: string;
  insert?: NoteEdit['insert'];
  append?: number;
  emptied?: number[];
  own: NoteEdit['own'];
};

/**
 * Collects an edit on `touched` pages. NOTE titles of others over a textbox there are taken over
 * (technical-design-note-title-takeover.md §4): the title goes, and the textbox carries the mark
 * wherever it is written. `takes`: only over these textboxes, when not all of a page is laid out again.
 */
export function editOn(pages: NotePages, touched: number[], now: Date, takes: (textbox: NoteElement) => boolean = () => true) {
  const add = new Map<number, StyledTextboxInsert[]>();
  const update: TextboxUpdate[] = [];
  const remove: ElementAt[] = [];
  const marks = new Map<NoteElement, string | null>();
  const titles: BackupTitle[] = [];
  const written = new Set<NoteElement>();
  for (const page of touched) {
    const elements = pages.get(page) ?? [];
    const plan = planTakeover(elements.filter(element => !isNormalTextElement(element) || takes(element)), now);
    for (const element of elements) {
      if (plan.textboxes.has(element.numInPage)) {
        marks.set(element, plan.textboxes.get(element.numInPage) ?? null);
      }
      if (plan.titles.includes(element.numInPage) && element.title) {
        titles.push({page, rect: titleRect(element.title), style: element.title.style});
        remove.push({page, element});
      }
    }
  }
  const addTo = (page: number, insert: StyledTextboxInsert) => {
    add.set(page, [...(add.get(page) ?? []), insert]);
  };
  const tagOf = (element: NoteElement) => (marks.has(element) ? marks.get(element) ?? null : element.userData);
  return {
    /** The block's textbox, its tag as it is after the takeover, and its style. */
    textbox(block: BlockAt) {
      const element = textboxOf(pages, block);
      return {element, userData: tagOf(element), style: textboxStyle(element.textBox), textBox: element.textBox};
    },
    update(block: BlockAt, to: TextboxUpdate['to']) {
      const element = textboxOf(pages, block);
      written.add(element);
      update.push({page: block.page, element, to});
    },
    remove(block: BlockAt) {
      const element = textboxOf(pages, block);
      written.add(element);
      remove.push({page: block.page, element});
    },
    add: addTo,
    /**
     * The block's textbox at its new place, with what changes of it. One that stays on its page (`stays`)
     * keeps its number and tag; one that goes is written there again and removed from where it was.
     */
    place(block: BlockAt, {page, rect, stays}: {page: number; rect: Rect; stays: boolean}, to: {userData?: string | null; textBox?: Partial<TextboxData>} = {}) {
      const element = textboxOf(pages, block);
      const userData = to.userData !== undefined ? to.userData : tagOf(element);
      const textBox = {...to.textBox, textRect: rect};
      written.add(element);
      if (stays) {
        update.push({page: block.page, element, to: {userData, textBox}});
        return;
      }
      remove.push({page: block.page, element});
      const after = {...element.textBox, ...textBox};
      addTo(page, {text: after.textContentFull ?? '', rect, userData, style: textboxStyle(after)});
    },
    finish({reason, insert, append, emptied, own}: EditFrame): NoteEdit {
      for (const page of touched) {
        for (const element of pages.get(page) ?? []) {
          if (marks.has(element) && !written.has(element)) {
            update.push({page, element, to: {userData: tagOf(element), textBox: {}}});
          }
        }
      }
      return {
        reason,
        insert: insert ?? {at: 0, count: 0},
        append: append ?? 0,
        add,
        update,
        remove,
        emptied: emptied ?? [],
        backup: {pages: touched, titles},
        own,
      };
    },
  };
}

/** An element after an update of the edit; no tag to write leaves the one it has. */
function updated(element: NoteElement, {userData, textBox}: TextboxUpdate['to']): NoteElement {
  return {...element, userData: userData ?? element.userData, textBox: element.textBox && {...element.textBox, ...textBox}};
}

function newTextbox({text, rect, style, userData}: StyledTextboxInsert, numInPage: number): NoteElement {
  return {
    uuid: '',
    type: TEXT_TYPE_NORMAL,
    layerNum: MAIN_LAYER,
    numInPage,
    userData: userData ?? null,
    textBox: {...style, textContentFull: text, textRect: rect},
    title: null,
    link: null,
    picture: null,
    geometry: null,
    drawnRect: null,
  };
}

/** 0, or the lowest number given to a new element so far. */
const lowestNumber = (elements: NotePage): number => Math.min(0, ...elements.map(element => element.numInPage));

function newLinkElement({rect, destPage, text, userData}: NewLink, numInPage: number): NoteElement {
  return {
    uuid: '',
    type: ELEMENT_TYPE_LINK,
    layerNum: MAIN_LAYER,
    numInPage,
    userData,
    textBox: null,
    title: null,
    link: {X: rect.left, Y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top, destPage, showText: text},
    picture: null,
    geometry: null,
    drawnRect: null,
  };
}

/**
 * These pages as they should be when the edit's textboxes are written, with the numbers pages have
 * then; titles and links not yet put right, emptied pages still there. New textboxes have negative
 * numbers.
 */
export function pagesAfter(pages: NotePages, edit: NoteEdit): Map<number, NotePage> {
  const after = new Map<number, NotePage>();
  for (const [page, elements] of pages) {
    const removed = new Set(edit.remove.filter(item => item.page === page).map(item => item.element.numInPage));
    const updates = new Map(edit.update.filter(item => item.page === page).map(item => [item.element.numInPage, item.to]));
    after.set(
      pageAfterInsert(edit.insert, page),
      elements
        .filter(element => !removed.has(element.numInPage))
        .map(element => {
          const to = updates.get(element.numInPage);
          return to ? updated(element, to) : element;
        }),
    );
  }
  for (const [page, inserts] of edit.add) {
    const elements = after.get(page) ?? [];
    const lowest = lowestNumber(elements);
    after.set(page, [...elements, ...inserts.map((insert, index) => newTextbox(insert, lowest - 1 - index))]);
  }
  return after;
}

/** Pages change their numbers with this edit: pages go in before others, or emptied ones go. */
export function renumbersPages({insert, emptied}: NoteEdit): boolean {
  return insert.count > 0 || emptied.length > 0;
}

/** The pages an edit without `renumbersPages` is about, new ones at the end included. */
export function pagesOfEdit({add, update, remove, backup, own}: NoteEdit): number[] {
  const pages = [...add.keys(), ...[...update, ...remove].map(item => item.page), ...backup.pages, ...(own?.pages ?? []), ...(own?.link ? [own.link.page] : [])];
  return [...new Set(pages)].sort((a, b) => a - b);
}

/**
 * The note as it should be once the edit is written, for the screens until then: with the new link,
 * without the emptied pages. Titles of ours are not in it yet, they only follow the text.
 */
export function noteAfter(pages: NotePages, edit: NoteEdit): Map<number, NotePage> {
  const after = pagesAfter(pages, edit);
  const gone = edit.emptied.filter(page => !after.get(page)?.some(isNormalTextElement));
  const note = new Map(
    [...after]
      .filter(([page]) => !gone.includes(page))
      .map(([page, elements]) => [page - gone.filter(removed => removed < page).length, elements] as const)
      .sort(([a], [b]) => a - b),
  );
  const link = edit.own?.link;
  if (link) {
    const elements = note.get(link.page) ?? [];
    note.set(link.page, [...elements, newLinkElement(link, lowestNumber(elements) - 1)]);
  }
  return note;
}

/**
 * The edit with our titles that go: those over textboxes that get a new text or level (`renamed`; NOTE
 * lists a title by the text it was made over), and those that cover nothing they belong to any more. Removed
 * with the old text, they cost no step of their own; the missing ones are added at the end.
 */
export function withStaleTitles(
  edit: NoteEdit,
  pages: NotePages,
  renamed: BlockAt[],
  {titleLevels, defaultLevel}: {titleLevels: number[]; defaultLevel: HeadingLevel},
): NoteEdit {
  const touched = new Map(edit.backup.pages.map(page => [page, pages.get(page) ?? []]));
  const after = pagesAfter(touched, edit);
  const emptied = new Set(edit.emptied);
  const titles = [...touched].flatMap(([page, elements]): ElementAt[] => {
    const later = pageAfterInsert(edit.insert, page);
    if (emptied.has(later)) {
      return [];
    }
    const stale = new Set(planTitles(after.get(later) ?? [], titleLevels, defaultLevel).remove);
    const rects = renamed.filter(block => block.page === page).map(block => textboxOf(pages, block).textBox.textRect);
    return elements
      .filter(element => {
        const own = isOwnTitle(element) && element.title ? titleRect(element.title) : null;
        return !!own && (stale.has(element.numInPage) || rects.some(rect => covers(own, rect)));
      })
      .map(element => ({page, element}));
  });
  return {...edit, remove: [...edit.remove, ...titles]};
}

/** An edit that only gives a textbox a block tag, unless it has one: its id, and the edit or null. */
export function tagEdit(pages: NotePages, block: BlockAt, id: string, tag: string): {id: string; edit: NoteEdit | null} {
  const existing = parseBlockTag(textboxOf(pages, block).userData)?.id;
  if (existing) {
    return {id: existing, edit: null};
  }
  const edit = editOn(pages, [], new Date());
  edit.update(block, {userData: tag, textBox: {}});
  return {id, edit: edit.finish({reason: 'marking a block', own: null})};
}
