/**
 * The actions of a To decide item, in groups (technical-design-review-clarity.md §4): first where
 * the text or mark goes ("Put it in the text"; Pick a mark first when the page has one,
 * technical-design-pick-mark-in-review.md §1), then what else to keep it as ("Keep it beside the
 * text"), then letting it go. A group's caption shows only when there is more than one group to
 * choose from, so an item with one way forward stays a single quiet row. Pure.
 */
import type {ToDecideItem} from './toDecide';

export type DecideActionId =
  | 'here'
  | 'adjust'
  | 'pickMark'
  | 'insertHere'
  | 'selectMark'
  | 'paragraphAbove'
  | 'paragraphBelow'
  | 'comment'
  | 'image'
  | 'ignore'
  | 'drop'
  | 'removeStrokes';

export const DECIDE_ACTION_LABEL: Record<DecideActionId, string> = {
  here: 'Here',
  adjust: 'Adjust…',
  pickMark: 'Pick a mark on this page ›',
  insertHere: 'Insert right here',
  selectMark: 'Draw a mark in the note ›',
  paragraphAbove: '‹ Paragraph above',
  paragraphBelow: 'Paragraph below ›',
  comment: 'Comment',
  image: 'Image',
  ignore: 'Ignore',
  drop: 'Drop…',
  removeStrokes: 'Remove strokes…',
};

export type DecideActionGroup = {caption: string | null; actions: DecideActionId[]};

/** What the item offers; each flag is one way forward the panel can take. */
export type DecideOffer = {
  kind: ToDecideItem['kind'];
  canHere: boolean;
  canAdjust: boolean;
  canPlaceHere: boolean;
  canIgnore: boolean;
  canDrop: boolean;
  /** Text without a mark: the page has a mark it can be linked to (`pickCandidates`). */
  canPick?: boolean;
};

const PLACE_CAPTION = 'Put it in the text';
const KEEP_CAPTION = 'Keep it beside the text';

export function decideActionGroups(offer: DecideOffer): DecideActionGroup[] {
  const place: DecideActionId[] = [];
  if (offer.canHere) {
    place.push('here');
  }
  if (offer.canAdjust) {
    place.push('adjust');
  }
  if (offer.kind === 'noMark' && offer.canPick) {
    place.push('pickMark');
  }
  if (offer.kind === 'noMark' || (offer.kind === 'placeOpen' && offer.canPlaceHere)) {
    place.push('insertHere');
  }
  if (offer.kind === 'noMark') {
    place.push('selectMark');
  }
  if (offer.kind === 'noParagraph') {
    place.push('paragraphAbove', 'paragraphBelow');
  }
  const keep: DecideActionId[] = offer.kind === 'noMark' ? ['comment', 'image'] : [];
  const away: DecideActionId[] = [];
  if (offer.kind === 'unclear' && offer.canIgnore) {
    away.push('ignore');
  }
  if (offer.canDrop) {
    away.push(offer.kind === 'unclear' ? 'removeStrokes' : 'drop');
  }
  const choices = [place, keep].filter(group => group.length > 0).length;
  const captioned = choices > 1;
  return [
    {caption: captioned ? PLACE_CAPTION : null, actions: place},
    {caption: captioned ? KEEP_CAPTION : null, actions: keep},
    {caption: null, actions: away},
  ].filter(group => group.actions.length > 0);
}
