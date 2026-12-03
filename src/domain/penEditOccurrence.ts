/**
 * One occurrence of a tag on a page (technical-design-copies-and-insert-here.md §1.5): a copy
 * carries the same tag on every element as its original, so when one tag is on a page more than
 * once, each tagged element belongs to the badge nearest to it, and an entry takes the badge
 * nearest to where its own badge is expected (`badgeAnchor`). With one badge of the tag on the page
 * every element of the tag is that occurrence's. Pure.
 */
import {placeDistance} from './penEditSync';
import type {PenEditRole} from './penEditTags';
import type {Rect} from './textboxModel';

export type TaggedItem<T> = {item: T; tagId: string; role: PenEditRole; rect: Rect | null};

/** The items of the occurrence of `tag` whose badge is nearest to `anchor`. */
export function occurrenceItems<T>(items: Array<TaggedItem<T>>, tag: string, anchor: Rect | null): T[] {
  const own = items.filter(item => item.tagId === tag);
  const badges = own.filter(item => item.role === 'snippet');
  if (badges.length <= 1) {
    return own.map(item => item.item);
  }
  const nearest = (rect: Rect | null) =>
    badges.reduce((best, badge) => (placeDistance(rect, badge.rect) < placeDistance(rect, best.rect) ? badge : best), badges[0]);
  const mine = nearest(anchor);
  return own.filter(item => (item.role === 'snippet' ? item === mine : nearest(item.rect) === mine)).map(item => item.item);
}
