/**
 * Finding textboxes again on another state of the note (technical-design-note-model.md §5.2): NOTE
 * renumbers a page with every insert and delete, and a change is shown before NOTE has given its new
 * textboxes numbers. So a panel, a selection or a planned change follows its textbox by what stays: its
 * place and text, else its tag, else its text, else its number. Pure.
 */
import {parseBlockTag} from '../blockTag';
import type {OutlineBlock} from '../outlineModel';
import {isNormalTextElement} from '../textboxEditPlan';
import type {Rect} from '../textboxModel';
import type {NotePages} from './edit';

/** Where a textbox is, and what it is known by. */
export type TextPlaceAt = {page: number; numInPage: number; text: string; tagId: string | null; rect: Rect};

export function placesOf(pages: NotePages): TextPlaceAt[] {
  return [...pages].flatMap(([page, elements]) =>
    elements.filter(isNormalTextElement).map(element => ({
      page,
      numInPage: element.numInPage,
      text: (element.textBox.textContentFull ?? '').trim(),
      tagId: parseBlockTag(element.userData)?.id ?? null,
      rect: element.textBox.textRect,
    })),
  );
}

/** What two states are matched by, the surest first; null: not to be found that way. */
const KEYS: Array<(place: TextPlaceAt) => string | null> = [
  ({page, numInPage, text}) => `${page}:${numInPage}:${text}`,
  ({tagId}) => tagId,
  ({page, text, rect}) => `${page}:${rect.left},${rect.top}:${text}`,
  ({page, text}) => `${page}:${text}`,
  ({text}) => text || null,
  ({page, numInPage}) => `${page}:${numInPage}`,
];

/** Each textbox of `before` with the one of `after` it is now; without an entry it is gone. */
export function followTexts<T extends TextPlaceAt>(before: T[], after: TextPlaceAt[]): Map<T, TextPlaceAt> {
  const found = new Map<T, TextPlaceAt>();
  const taken = new Set<TextPlaceAt>();
  for (const keyOf of KEYS) {
    const open = new Map<string, TextPlaceAt[]>();
    after.forEach(place => {
      const key = taken.has(place) ? null : keyOf(place);
      if (key !== null) {
        open.set(key, [...(open.get(key) ?? []), place]);
      }
    });
    before.forEach(place => {
      const key = found.has(place) ? null : keyOf(place);
      const match = key === null ? undefined : open.get(key)?.shift();
      if (match) {
        found.set(place, match);
        taken.add(match);
      }
    });
  }
  return found;
}

export const placeKey = ({page, numInPage}: {page: number; numInPage: number}): string => `${page}:${numInPage}`;

/** The outline's blocks where their textboxes are on `pages`; the same list when all are where they were. */
export function blocksOn(pages: NotePages, blocks: OutlineBlock[]): OutlineBlock[] {
  const now = followTexts(blocks, placesOf(pages));
  const moved = (block: OutlineBlock) => {
    const place = now.get(block);
    return place && (place.page !== block.page || place.numInPage !== block.numInPage) ? place : null;
  };
  return blocks.some(moved)
    ? blocks.map(block => {
        const place = moved(block);
        return place ? {...block, page: place.page, numInPage: place.numInPage, rect: place.rect} : block;
      })
    : blocks;
}

export const blockOn = (pages: NotePages, block: OutlineBlock): OutlineBlock => blocksOn(pages, [block])[0];
