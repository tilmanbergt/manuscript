import {asideDividerTag, formatBlockTag} from '../../blockTag';
import type {LayoutBlock, Placement} from '../../outlineLayout';
import type {PluginSettings} from '../../settingsModel';
import type {StyledTextboxInsert} from '../../textboxInsert';
import type {PlanContext} from './pageCheck';

/**
 * The aside divider the plugin writes (technical-design-aside-area.md §3.3): a textbox "Set aside"
 * in the style of a `#` heading, tagged `k: 'a'`, at the top of the aside area's first page. Its
 * title follows from the title sync. The user may rename it on the page: the tag makes it the
 * divider, not its text. Pure.
 */

/** The divider's key while it is planned (it has no block yet). */
export const ASIDE_DIVIDER_KEY = '#aside-divider';

export const ASIDE_DIVIDER_TEXT = 'Set aside';

function dividerStyle(settings: PluginSettings): StyledTextboxInsert['style'] {
  const heading = settings.import.structure.heading1;
  return {
    fontSize: heading.fontSize,
    fontPath: null,
    textAlign: 0,
    textBold: heading.bold ? 1 : 0,
    textItalics: 0,
    textFrameWidthType: 0,
    textFrameStyle: 0,
    textEditable: 0,
  };
}

/** The divider as a block to lay out: the text area's width, its measured height. */
export async function asideDividerBlock(
  {settings, measureHeight}: PlanContext,
  area: {left: number; right: number},
): Promise<LayoutBlock> {
  const height = await measureHeight(ASIDE_DIVIDER_TEXT, area.right - area.left, dividerStyle(settings).fontSize, undefined, undefined);
  return {
    key: ASIDE_DIVIDER_KEY,
    page: -1,
    rect: {left: area.left, right: area.right, top: 0, bottom: Math.ceil(height)},
    startsPage: true,
  };
}

/** The divider textbox to insert at its place. */
export function asideDividerInsert(settings: PluginSettings, place: Placement, now: Date): StyledTextboxInsert {
  return {
    text: ASIDE_DIVIDER_TEXT,
    rect: place.rect,
    userData: formatBlockTag(asideDividerTag(now)),
    style: dividerStyle(settings),
  };
}
