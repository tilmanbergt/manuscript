import type {NoteKind} from '../domain/penEditTags';
import {holdHostWork} from './hostWork';
import {newPenEditId} from '../domain/penEditTags';
import type {LassoSnapshot} from '../supernote/lassoRead';
import {
  discardSidemarkData,
  readSidemarkLasso,
  recycleLasso,
  storeSidemarkData,
  lassoSource,
  writeSidemark,
  type SidemarkLasso,
  type SidemarkStoring,
} from './sidemarkWrite';
import type {PenEditTagOutcome} from './penEditTag';
import {startTagLog} from './tagStepLog';

/**
 * The "Comment or Image" lasso button (technical-design-comments-images.md §3.1): the lassoed
 * handwriting becomes a comment or an image - a sidemark that needs no mark, so nothing is looked
 * for before it. The lasso is read and its strokes and picture stored at once; the small card
 * (`NoteKindCard`) asks Comment · Image, and only the choice writes the entry, the tag on the
 * strokes and the sign (a speech bubble with "C", or a plain double frame). Cancel writes nothing.
 * The lasso snapshot is kept here while the card is open.
 */

type PendingNote = {
  id: string;
  lasso: Extract<SidemarkLasso, {ok: true}>;
  storing: SidemarkStoring;
};

let pending: PendingNote | null = null;
let running = false;

/** Forgets the waiting lasso: its stored strokes and picture go, its elements are given back. */
async function forgetPending(): Promise<void> {
  const current = pending;
  pending = null;
  if (current) {
    recycleLasso(current.lasso.snap);
    await discardSidemarkData(current.id, current.storing);
  }
}

/** Holds the host queue while it runs (technical-design-pen-up-record.md §2). */
export async function startNoteTag(): Promise<PenEditTagOutcome> {
  const release = holdHostWork();
  try {
    return await startNoteTagHeld();
  } finally {
    release();
  }
}

/**
 * Reads the lasso for a comment or image. `chooseNote` means the card is to open and wait for the
 * choice; anything else is the outcome to show.
 */
async function startNoteTagHeld(): Promise<PenEditTagOutcome> {
  if (running) {
    console.warn('[NoteTag] tag already running - press ignored');
    return {kind: 'busy'};
  }
  running = true;
  // A card left open from an earlier press is not answered any more.
  await forgetPending();
  const id = newPenEditId(new Date());
  let snap: LassoSnapshot | null = null;
  const log = await startTagLog('note', id);
  try {
    await log('lasso.read');
    const read = await readSidemarkLasso(id, '[NoteTag]');
    snap = read.snap;
    if (!read.lasso.ok) {
      await log('end', {outcome: read.lasso.empty ? 'empty' : 'failed'});
      recycleLasso(snap);
      return read.lasso.empty
        ? {kind: 'failed', detail: 'Lasso handwriting to keep it as a comment or an image.'}
        : {kind: 'failed', detail: read.lasso.detail};
    }
    pending = {id, lasso: read.lasso, storing: storeSidemarkData(id, read.lasso.snap)};
    await log('end', {outcome: 'chooseNote', page: read.lasso.page, strokes: read.lasso.snap.strokes.length});
    console.log('[NoteTag] waiting for the choice', JSON.stringify({id, page: read.lasso.page, strokes: read.lasso.snap.strokes.length}));
    return {kind: 'chooseNote'};
  } catch (error) {
    recycleLasso(snap);
    console.error('[NoteTag] lasso not read', JSON.stringify({id, error: String(error)}));
    return {kind: 'failed', detail: error instanceof Error ? error.message : 'The handwriting could not be read.'};
  } finally {
    running = false;
  }
}

/** Holds the host queue while it runs (technical-design-pen-up-record.md §2). */
export async function chooseNoteKind(kind: NoteKind): Promise<PenEditTagOutcome | null> {
  const release = holdHostWork();
  try {
    return await chooseNoteKindHeld(kind);
  } finally {
    release();
  }
}

/**
 * The card's choice: the entry with its kind, the tag on the strokes, the sign, save. Returns
 * null when it is on the page, else the outcome that says why not.
 */
async function chooseNoteKindHeld(kind: NoteKind): Promise<PenEditTagOutcome | null> {
  const current = pending;
  if (!current || running) {
    return {kind: 'failed', detail: 'The lassoed handwriting is no longer known. Please lasso it again.'};
  }
  running = true;
  pending = null;
  let written = false;
  const start = Date.now();
  const log = await startTagLog('note', current.id, {kind, page: current.lasso.page, strokes: current.lasso.snap.strokes.length});
  try {
    const result = await writeSidemark({
      id: current.id,
      kind,
      source: lassoSource(current.lasso),
      number: null,
      mark: null,
      note: {},
      strokes: current.lasso.snap.strokeElements.map(element => ({element, role: 'stroke' as const})),
      extra: {badges: [], numbers: []},
      storing: current.storing,
      log,
    });
    if (!result.ok) {
      await log('end', {outcome: 'failed', detail: result.detail});
      return {kind: 'failed', detail: result.detail};
    }
    await log('end', {outcome: 'written'});
    written = true;
    console.log(
      '[NoteTag] tag',
      JSON.stringify({
        id: current.id,
        kind,
        page: current.lasso.page,
        strokes: current.lasso.snap.strokes.length,
        strokesTagged: result.tagged.tagged,
        hasPicture: result.picture.kept,
        saved: result.placed.saved,
        totalMs: Date.now() - start,
      }),
    );
    return null;
  } catch (error) {
    console.error('[NoteTag] tag failed', JSON.stringify({id: current.id, error: String(error)}));
    return {kind: 'failed', detail: error instanceof Error ? error.message : 'The tag could not be saved.'};
  } finally {
    if (!written) {
      await discardSidemarkData(current.id, current.storing);
    }
    recycleLasso(current.lasso.snap);
    running = false;
  }
}

/** Cancel on the card: nothing is written, the stored handwriting goes. */
export async function cancelNoteTag(): Promise<void> {
  await forgetPending();
}
