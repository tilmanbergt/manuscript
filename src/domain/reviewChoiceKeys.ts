/**
 * Keys for the Review's choices on plain marks (Adjust's edges, capitals, punctuation) that stay
 * the same when a page is read again: an operation's id comes from the mark's stroke uuid, which
 * NOTE gives anew on every read (host facts §3), so the choices are kept by what the mark does
 * instead - its page, kind, textbox, line and where in the original text it starts. Pure.
 */
import type {EdgeShift} from './edgeShift';
import type {RowOptions} from './markerAssembly';
import type {OperationDraft} from './markerTypes';

/** A plain mark's choices, kept by key. */
export type KeptChoice = {shift?: EdgeShift; row?: RowOptions[string]};

export function choiceKeyOf(
  page: number,
  operation: Pick<OperationDraft['operation'], 'kind' | 'targetTextboxNumInPage' | 'lineIndex' | 'textStart'>,
): string {
  return [page, operation.kind, operation.targetTextboxNumInPage, operation.lineIndex, operation.textStart].join('|');
}

/** Every plain mark's operation id on the pages read, with its key (tagged text keeps its own). */
export function choiceKeys(pages: Array<{page: number; drafts: OperationDraft[]}>): Map<string, string> {
  const keys = new Map<string, string>();
  pages.forEach(({page, drafts}) =>
    drafts.forEach(({operation}) => {
      if (!operation.penEditId) {
        keys.set(operation.id, choiceKeyOf(page, operation));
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
