/**
 * Paths on the Supernote: always joined with `/` (docs/dev/supernote-host-facts.md). One place for
 * taking a path apart and putting it together, so every screen and file shows names the same way.
 */

const DEVICE_ROOT = '/storage/emulated/0/';

/** The last segment of a path: a file's name, or a folder's name with or without a trailing `/`. */
export function fileName(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : path;
}

/** The folder of a path, without a trailing `/`; "" for a bare name or a path right under `/`. */
export function folderOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash > 0 ? path.slice(0, slash) : '';
}

/** Parts joined with one `/` between them; a leading `/` of the first part is kept. */
export function joinPath(...parts: string[]): string {
  const joined = parts.filter(part => part !== '').join('/');
  return joined.replace(/\/{2,}/g, '/');
}

/**
 * A name without its extension: without `extension` (e.g. ".txt", any case) only when it ends with
 * that one, otherwise without whatever follows the last dot. A name that starts with its only dot
 * (".hidden") is left as it is.
 */
export function withoutExtension(name: string, extension?: string): string {
  if (extension !== undefined) {
    return name.toLowerCase().endsWith(extension.toLowerCase()) ? name.slice(0, name.length - extension.length) : name;
  }
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** A folder as screens show it: without the device root, e.g. "Document/Essays". */
export function shownFolder(path: string): string {
  return path.startsWith(DEVICE_ROOT) ? path.slice(DEVICE_ROOT.length) : path;
}
