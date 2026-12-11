/**
 * Keys for the Review's choices on plain marks (Adjust's edges, capitals, punctuation) that stay
 * the same when a page is read again: an operation's id comes from the mark's stroke uuid, which
 * NOTE gives anew on every read (host facts §3), so the choices are kept by what the mark does
 * instead - its page, kind, textbox, line and where in the original text it starts. Pure.
 */
import type {EdgeShift} from './edgeShift';
import type {RowOptions} from './marks/assemble';
import type {Change} from './markerTypes';

/** A plain mark's choices, kept by key; `confirmed`: an unsure place the user said looks right. */
export type KeptChoice = {shift?: EdgeShift; row?: RowOptions[string]; confirmed?: boolean};

export function choiceKeyOf(page: number, change: Pick<Change, 'kind' | 'numInPage' | 'lineIndex' | 'range'>): string {
  return [page, change.kind, change.numInPage, change.lineIndex, change.range.start].join('|');
}

/**
 * The key "Looks right" on an unsure place is kept under (technical-design-page-parts-to-decide.md
 * §3.6): tagged text by its pen edit, whose id stays; a plain mark like its other choices.
 */
export function placeKeyOf(page: number, change: Pick<Change, 'kind' | 'numInPage' | 'lineIndex' | 'range' | 'owner'>): string {
  return change.owner ? [page, 'pen', change.owner.penEditId].join('|') : choiceKeyOf(page, change);
}

/** Every plain mark's change id on the pages read, with its key (tagged text keeps its own). */
export function choiceKeys(pages: Array<{page: number; changes: Change[]}>): Map<string, string> {
  const keys = new Map<string, string>();
  pages.forEach(({page, changes}) =>
    changes.forEach(change => {
      if (!change.owner) {
        keys.set(change.id, choiceKeyOf(page, change));
      }
    }),
  );
  return keys;
}

/** The kept choices of the operations shown that the Review doesn't hold yet, by operation id. */
export function choicesToRestore(
  keys: Map<string, string>,
  kept: Map<string, KeptChoice>,
  held: {shifts: Record<string, EdgeShift>; rows: RowOptions},
): Array<{operationId: string; choice: KeptChoice}> {
  const restore: Array<{operationId: string; choice: KeptChoice}> = [];
  keys.forEach((key, operationId) => {
    const choice = kept.get(key);
    if (!choice) {
      return;
    }
    const shift = choice.shift && !held.shifts[operationId] ? choice.shift : undefined;
    const row = choice.row && !held.rows[operationId] ? choice.row : undefined;
    if (shift || row) {
      restore.push({operationId, choice: {shift, row}});
    }
  });
  return restore;
}
