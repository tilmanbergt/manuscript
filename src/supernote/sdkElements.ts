import {PluginCommAPI, type Element} from 'sn-plugin-lib';

/**
 * Giving elements back to the SDK's element cache. The SDK has two ways, and each kind of element
 * needs its own: elements read with the file API (`PluginFileAPI.getElements`) release with
 * `element.recycle()` (`recycleElements`); elements the plugin created or read from the lasso
 * release by uuid with `PluginCommAPI.recycleElement` (`recycleByUuid`). A failed recycle only
 * keeps a cached element a little longer, so both are silent.
 */

export async function recycleElements(elements: Element[]): Promise<void> {
  await Promise.all(
    elements.map(element =>
      typeof element.recycle === 'function' ? element.recycle().catch(() => undefined) : Promise.resolve(undefined),
    ),
  );
}

export function recycleByUuid(elements: Element[]): void {
  for (const element of elements) {
    try {
      PluginCommAPI.recycleElement(element.uuid);
    } catch {
      // silent: see above
    }
  }
}
