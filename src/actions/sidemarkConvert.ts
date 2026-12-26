import {
  badgeAnchor,
  canConvertSidemark,
  convertSidemarkEntry,
  placedHere,
  tagId,
  updatePenEdit,
  type PenEditEntry,
  type SidemarkKind,
} from '../domain/penEditModel';
import {changePenEditIndex, readPenEditIndex} from '../storage/penEditStore';
import {replaceSnippetSign, setSnippetNumber} from '../supernote/penEditElements';
import {getSettings} from '../storage/settingsFile';
import {logInfo, logWarn} from '../utils/log';

/**
 * What tagged text is changes, and its sign on the page with it: it becomes "?" (text waiting for
 * its mark), a comment or an image (technical-design-comments-images.md §3.3), or text inserted
 * right here (the pin, technical-design-place-here-pin.md). Always the entry first, then its sign;
 * if the sign can't change, the entry is set back and the error says so. The strokes keep their
 * tags.
 */

/** The entry changes, then its sign; a sign that can't change sets the entry back and throws `failed(error)`. */
async function changeWithSign(
  before: PenEditEntry,
  change: (entry: PenEditEntry) => PenEditEntry,
  sign: () => Promise<{changed: boolean; error: string | null}>,
  failed: (error: string) => string,
): Promise<void> {
  await changePenEditIndex(current => updatePenEdit(current, before.id, change));
  const result = await sign();
  logInfo('Sidemark', 'sign', {id: before.id, page: before.page, changed: result.changed, error: result.error});
  if (!result.changed) {
    await changePenEditIndex(current => updatePenEdit(current, before.id, () => before)).catch(error =>
      logWarn('Sidemark', 'entry not set back', error),
    );
    throw new Error(failed(result.error ?? 'unknown error'));
  }
}

async function entryOf(id: string): Promise<PenEditEntry | undefined> {
  const {index} = await readPenEditIndex();
  return index.entries.find(entry => entry.id === id);
}

const NAMES: Record<SidemarkKind, string> = {unpaired: 'text', comment: 'comment', image: 'image'};

export async function convertSidemark(id: string, kind: SidemarkKind): Promise<void> {
  const before = await entryOf(id);
  if (!before || !canConvertSidemark(before)) {
    throw new Error('This text is linked to its mark or no longer on the page.');
  }
  if (before.kind === kind) {
    return;
  }
  // A copy's sign carries its original's tag; only this occurrence's sign changes.
  await changeWithSign(
    before,
    entry => convertSidemarkEntry(entry, kind),
    () =>
      replaceSnippetSign(
        before.notePath,
        before.page,
        tagId(before),
        {from: before.kind, to: kind, fallback: badgeAnchor(before), anchor: badgeAnchor(before), fromHere: before.placement === 'here'},
        getSettings().experimental.drawnNumbers,
      ),
    error => `Could not change the sign on the page to a ${NAMES[kind]} (${error}). Please try again.`,
  );
}

/**
 * "Insert right here" (technical-design-fine-marks.md §8): the text goes in as a new paragraph
 * where its handwriting starts, and its "?" becomes the pin. The review reads the page again.
 */
export async function placePenEditHere(id: string): Promise<void> {
  const before = await entryOf(id);
  if (!before) {
    throw new Error('This text is no longer on the page.');
  }
  await changeWithSign(
    before,
    placedHere,
    () => setSnippetNumber(before.notePath, before.page, tagId(before), null, badgeAnchor(before), true),
    error => `Could not put the pin on the page (${error}). Please try again.`,
  );
}
