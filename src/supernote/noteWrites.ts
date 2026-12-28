import {timed} from '../utils/perf';

/**
 * Every change to a note says here what it touched, so whoever holds pages read before knows which
 * ones no longer say what the note holds (`actions/note/noteStore.ts`). The supernote functions
 * that change a note run their SDK call through `announced`; no caller has to think of it, and a
 * call that failed counts too: what it left behind is only known by reading.
 */
export type NoteWrite =
  /** A page of the note file. */
  | {kind: 'page'; notePath: string; page: number}
  /** An empty page now stands at `page`; the pages from there on moved by one. */
  | {kind: 'pageAdded' | 'pageRemoved'; notePath: string; page: number}
  /** A page of the open note, or all of it when the call doesn't say (null). The file follows with the next save. */
  | {kind: 'openNote'; page: number | null}
  /** The open note was saved: its file holds the changes made there. */
  | {kind: 'saved'}
  /** Pages were being added or removed when a call failed. */
  | {kind: 'unknown'; notePath: string};

type Listener = (write: NoteWrite) => void;

const listeners = new Set<Listener>();

export function onNoteWrite(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function announce(write: NoteWrite): void {
  listeners.forEach(listener => listener(write));
}

/**
 * Runs a call that changes the note, then says what it touched, also when it failed (`failed`, else
 * the same). How long NOTE took is in the timings as "sdk.{name}".
 */
export async function announced<T>(name: string, write: NoteWrite, call: () => Promise<T>, failed: NoteWrite = write): Promise<T> {
  let done = false;
  try {
    const result = await timed(`sdk.${name}`, call, 'page' in write && write.page !== null ? {page: write.page} : undefined);
    done = true;
    return result;
  } finally {
    announce(done ? write : failed);
  }
}
