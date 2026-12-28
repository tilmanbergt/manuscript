import {PluginCommAPI, PluginFileAPI, TextBox, type Element} from 'sn-plugin-lib';
import type {StyledTextboxInsert} from '../domain/textboxInsert';
import {MAIN_LAYER, TEXT_TYPE_NORMAL} from '../domain/textboxModel';
import {announced} from './noteWrites';
import {recycleByUuid} from './sdkElements';
import {assertApiSuccess, assertBooleanSuccess, type SdkResponse} from './sdkResult';
import {logInfo} from '../utils/log';

/**
 * The one way the plugin puts new elements on a page: the host creates each element
 * (`createElement`; a template can't be copied), a builder fills it, all go in with one call, and
 * the created elements are given back. Textboxes, titles and links each only bring their builder.
 */

/** Creates one element for `page` and fills it. */
export type ElementBuilder = (page: number) => Promise<Element>;

/** An empty element of `type` on the main layer of `page`. */
export async function createElementOn(page: number, type: number): Promise<Element> {
  const element = assertApiSuccess(
    (await PluginCommAPI.createElement(type)) as SdkResponse<Element>,
    'NOTE could not create a new element.',
  );
  element.pageNum = page;
  element.layerNum = MAIN_LAYER;
  return element;
}

/** Builds a textbox. */
export function textboxBuilder(insert: StyledTextboxInsert): ElementBuilder {
  return async page => {
    const element = await createElementOn(page, TEXT_TYPE_NORMAL);
    element.textBox = Object.assign(element.textBox ?? new TextBox(), insert.style, {
      textContentFull: insert.text,
      textRect: insert.rect,
      textDigestData: null,
    });
    if (insert.userData) {
      element.userData = insert.userData;
    }
    return element;
  };
}

async function insertBuilt(
  page: number,
  builders: ElementBuilder[],
  insert: (elements: Element[]) => Promise<unknown>,
  check: (response: SdkResponse<boolean>) => void,
): Promise<void> {
  if (builders.length === 0) {
    return;
  }
  const elements: Element[] = [];
  try {
    for (const build of builders) {
      elements.push(await build(page));
    }
    const result = (await insert(elements)) as SdkResponse<boolean>;
    logInfo('PageElementInsert', 'inserted', {page, types: elements.map(element => element.type), result});
    check(result);
  } finally {
    recycleByUuid(elements);
  }
}

/** Writes new elements into the note file; the caller saves the note before, as for every file change. */
export function insertBuiltElements(notePath: string, page: number, builders: ElementBuilder[], failure: string): Promise<void> {
  return insertBuilt(
    page,
    builders,
    elements => announced('insert', {kind: 'page', notePath, page}, () => PluginFileAPI.insertElements(notePath, page, elements)),
    response => assertBooleanSuccess(response, failure),
  );
}

/**
 * Puts new elements on a page of the open note, for a change made in the open note (a lasso
 * action); the caller saves the note afterwards.
 */
export function insertBuiltElementsInOpenNote(page: number, builders: ElementBuilder[], failure: string): Promise<void> {
  return insertBuilt(
    page,
    builders,
    elements => announced('insertOpen', {kind: 'openNote', page}, () => PluginCommAPI.insertPageElements(elements, page, null)),
    response => assertApiSuccess(response, failure),
  );
}
