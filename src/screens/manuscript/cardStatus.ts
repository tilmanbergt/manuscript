/**
 * Which message the Manuscript card's status line shows (technical-design-bottom-strip.md §3.3). A
 * message is a `CardMessage`: its text with the way to forget it where it is kept. Something that
 * happened is kept by the hook that did it; something that is so (new files in the folder) is found
 * again on every render, so the card remembers which of those texts were put away.
 */
import {filesHeldBack} from '../../actions/linkedFiles';
import {FILE_STATE_LABEL} from '../../domain/fileState';
import {plural} from '../../domain/plural';
import {sourceFileName} from '../../domain/sourceRecord';
import type {FrameStatus} from '../../ui/frameStatus';
import type {LinkedFiles} from './useLinkedFiles';

export type CardMessage = {
  status: FrameStatus;
  forget: () => void;
  /** Stays when the page or the tab changes, though it is no error. */
  staysOnTurn?: boolean;
};

export type MessageOwner = {status: FrameStatus | null; clearStatus: () => void};

/** The message a hook keeps, if any. */
export const messageOf = ({status, clearStatus}: MessageOwner): CardMessage | null => (status ? {status, forget: clearStatus} : null);

const WEIGHT = {result: 0, notice: 1, error: 2};

/** Two messages as one, the first one's text first: what the card did, then what became of the linked files. */
export function joined(first: CardMessage | null, second: CardMessage | null): CardMessage | null {
  if (!first || !second) {
    return first ?? second;
  }
  const [a, b] = [first.status, second.status];
  return {
    status: {kind: WEIGHT[a.kind] >= WEIGHT[b.kind] ? a.kind : b.kind, text: `${a.text} ${b.text}`, action: a.action ?? b.action},
    forget: () => {
      first.forget();
      second.forget();
    },
  };
}

/** What holds about the linked files and needs the user, most important first. */
export function fileNotices(source: LinkedFiles, readyCount: number): string[] {
  const {note, toWrite} = source;
  if (!note) {
    return [];
  }
  const notices: string[] = [];
  if (note.crossings > 0) {
    notices.push(`${plural(note.crossings, 'block')} under another file's title: Update file asks whether to move them.`);
  }
  if (readyCount > 0 || source.busy || source.finding) {
    return notices;
  }
  if (toWrite.length > 0 || source.indexStale) {
    const changed = toWrite.filter(file => file.diff.changedBlocks > 0);
    return changed.length === 0
      ? notices
      : [...notices, `Not in the file yet: ${changed.map(file => `${sourceFileName(file.record)}, ${plural(file.diff.changedBlocks, 'changed block')}`).join(' · ')}.`];
  }
  const {folder} = note;
  if (folder && folder.newFiles.length > 0) {
    notices.push(`${plural(folder.newFiles.length, 'new file')} in ${folder.name}: Files → Add.`);
  }
  if (folder?.index === 'changedOutside') {
    notices.push('index.txt was changed in Obsidian: Files → Rewrite index.txt.');
  }
  const held = filesHeldBack(note);
  if (held.length > 0) {
    notices.push(`${plural(held.length, 'file')} changed here but can't be written (${FILE_STATE_LABEL[held[0].state].toLowerCase()}): see Files.`);
  }
  return notices;
}
