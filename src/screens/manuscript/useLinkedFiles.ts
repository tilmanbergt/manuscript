/**
 * The Manuscript card's linked files (technical-design-linked-files.md §3): which files the note's
 * dividers and tags point to and how each stands, read in the background once the current page is
 * shown; whether they follow every change (a setting, technical-design-bottom-strip.md §4); the write
 * after an Apply or from "Update"; the question before protected blocks leave their files; and
 * what the Files tab offers per file (Save as copy, Save to EXPORT, Unlink) and for the note (Restore titles).
 */
import {fileName} from '../../domain/devicePath';
import {useCallback, useEffect, useRef, useState} from 'react';
import {
  filesToWrite,
  indexToWrite,
  setFilesLeftOut,
  setFolderOrdered,
  readLinkedNote,
  saveFileCopy,
  unlinkFile,
  writeLinkedFiles,
  writeResultText,
  type LinkedFile,
  type LinkedNote,
  type PendingMove,
  type PendingRemoval,
} from '../../actions/linkedFiles';
import {inOrder, whenWritten} from '../../actions/note/changeNote';
import {addLinkedFiles} from '../../actions/textImport';
import {userMessage} from '../../domain/userMessage';
import type {NoteInfo} from '../../supernote/noteElements';
import type {FrameStatus} from '../../ui/frameStatus';
import {useBusyAction} from '../../ui/useBusyAction';
import {restoreTitles as restoreNoteTitles} from '../../actions/ownElements';
import {getSettings, updateSettings} from '../../storage/settingsFile';
import {logWarn} from '../../utils/log';

export interface LinkedFiles {
  note: LinkedNote | null;
  /** Files Update would write now. */
  toWrite: LinkedFile[];
  /** Update would also write the folder's index.txt. */
  indexStale: boolean;
  /** Files were added to the note: the card is out of date and only closes. */
  added: boolean;
  /** True while the note's textboxes are read to find the files and compare them. */
  finding: boolean;
  busy: boolean;
  status: FrameStatus | null;
  /** Puts the message in `status` away. */
  clearStatus: () => void;
  progress: string | null;
  /** The warnings of the last write (or the dry run until then). */
  warnings: string[];
  /** The setting: the files are written after every change of the note's text, in all notes. */
  alsoUpdate: boolean;
  setAlsoUpdate: (on: boolean) => void;
  /** Protected blocks deleted on the page, waiting for Remove / Keep before the write. */
  confirm: Question | null;
  /** The answer to `confirm`: yes = remove the protected blocks / move the textboxes. */
  answer: (yes: boolean) => void;
  /** Reads the note again and compares it with the files (after the note changed). */
  refind: () => void;
  /** Writes every file that changed here. */
  write: () => void;
  /** Every change of the note's text by the card ends here: the files follow it, unless `alsoUpdate` is off. */
  follow: () => void;
  /** When the files have followed every change so far. */
  whenFollowed: () => Promise<void>;
  saveCopy: (sourceId: string, mode: 'copy' | 'export') => void;
  unlink: (file: LinkedFile) => void;
  restoreTitles: () => void;
  /** Folder mode: add files of the folder after the last page. */
  addFiles: (names: string[]) => void;
  /** Folder mode: leave files out (not offered again), or take them back. */
  leaveOut: (names: string[], leave: boolean) => void;
  setOrdered: (ordered: boolean) => void;
  /** Overwrite an index.txt changed in Obsidian with the note's order. */
  rewriteIndex: () => void;
}

/**
 * What the write asks before it goes on: textboxes moved under another file's title (Move / Keep
 * apart), or protected blocks deleted on the page (Remove / Keep).
 */
export type Question = {kind: 'moves'; moves: PendingMove[]} | {kind: 'protected'; pending: PendingRemoval[]};

/** What a step says when it is done; a text alone is a result. */
type Said = Pick<FrameStatus, 'kind' | 'text'>;

type Answers = {protectedAnswer?: 'remove' | 'keep'; movesAnswer?: 'move' | 'keep'};

function dryRunWarnings(note: LinkedNote | null): string[] {
  const files = note?.files ?? [];
  return files.flatMap(file =>
    file.regeneration.warnings.map(warning =>
      files.length > 1 ? `${fileName(file.record.filePath)}: ${warning}` : warning,
    ),
  );
}

export function useLinkedFiles(info: NoteInfo | null, ready: boolean): LinkedFiles {
  const [note, setNote] = useState<LinkedNote | null>(null);
  const [finding, setFinding] = useState(false);
  const {busy, progress, status, setStatus, run: runBusy} = useBusyAction();
  const [warnings, setWarnings] = useState<string[]>([]);
  const [alsoUpdate, setAlsoUpdateState] = useState(() => getSettings().linkedFiles.alsoUpdate);
  const [confirm, setConfirm] = useState<Question | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [added, setAdded] = useState(false);
  const started = useRef(false);

  const find = useCallback(
    (): Promise<LinkedNote | null> => {
      if (!info) {
        return Promise.resolve(null);
      }
      setFinding(true);
      // From the note as written, never from what is only shown: a file holds no text the note doesn't.
      return whenWritten()
        .then(() => readLinkedNote(info.notePath, info.pageCount))
        .then(found => {
          setNote(found);
          setWarnings(dryRunWarnings(found));
          return found;
        })
        .catch(error => {
          logWarn('SourceLink', 'not found', error);
          setStatus({kind: 'error', text: userMessage(error, 'Could not read the note to compare it with its text files.')});
          return null;
        })
        .finally(() => setFinding(false));
    },
    [info, setStatus],
  );

  // Once the current page shows, quietly in the background.
  useEffect(() => {
    if (info && ready && !started.current) {
      started.current = true;
      find();
    }
  }, [find, info, ready]);

  const refind = useCallback(() => {
    void find();
  }, [find]);

  /** Runs a step that changes files or the note, then reads the note again. */
  const step = useCallback(
    (label: string, work: () => Promise<Said | string | null>, failure: string) => {
      if (busy) {
        return;
      }
      runBusy(label, () => inOrder(work), {
        fallback: failure,
        log: ['SourceLink', 'step failed'],
        onDone: async said => {
          if (said !== null) {
            setStatus(typeof said === 'string' ? {kind: 'result', text: said} : said);
          }
          await find();
        },
        errorText: message => (message.startsWith("Can't write") ? `${message} Files → Save to EXPORT.` : message),
      });
    },
    [busy, find, runBusy, setStatus],
  );

  const run = useCallback(
    (given: Answers, rewriteIndex = false) => {
      if (!info || !note) {
        return;
      }
      step(
        'Writing the files…',
        async () => {
          const result = await writeLinkedFiles({
            notePath: info.notePath,
            pageCount: info.pageCount,
            ...given,
            rewriteIndex,
          });
          if (result.kind === 'confirm') {
            setAnswers(given);
            setConfirm(
              result.moves.length > 0 ? {kind: 'moves', moves: result.moves} : {kind: 'protected', pending: result.pending},
            );
            return {kind: 'notice', text: writeResultText(result)};
          }
          setConfirm(null);
          setAnswers({});
          setWarnings(result.warnings);
          return {kind: result.skipped.length > 0 || result.warnings.length > 0 ? 'notice' : 'result', text: writeResultText(result)};
        },
        'The text files could not be written.',
      );
    },
    [info, note, step],
  );

  const setAlsoUpdate = useCallback((on: boolean) => {
    updateSettings(settings => ({...settings, linkedFiles: {...settings.linkedFiles, alsoUpdate: on}}));
    setAlsoUpdateState(on);
  }, []);

  const write = useCallback(() => run({}), [run]);

  // A change during a write isn't forgotten: the files follow it once that write is done.
  const waiting = useRef(false);
  const follow = useCallback(() => {
    if (busy) {
      waiting.current = true;
    } else if (note && alsoUpdate) {
      write();
    } else {
      refind();
    }
  }, [alsoUpdate, busy, note, refind, write]);
  useEffect(() => {
    if (!busy && waiting.current) {
      waiting.current = false;
      follow();
    }
  }, [busy, follow]);
  const following = useRef<Array<() => void>>([]);
  useEffect(() => {
    if (!busy && !waiting.current) {
      following.current.splice(0).forEach(done => done());
    }
  });
  const busyNow = useRef(busy);
  busyNow.current = busy;
  const whenFollowed = useCallback(
    () => (busyNow.current || waiting.current ? new Promise<void>(resolve => following.current.push(resolve)) : Promise.resolve()),
    [],
  );

  const answer = useCallback(
    (yes: boolean) => {
      if (confirm?.kind === 'moves') {
        run({...answers, movesAnswer: yes ? 'move' : 'keep'});
      } else if (confirm) {
        run({...answers, protectedAnswer: yes ? 'remove' : 'keep'});
      }
    },
    [answers, confirm, run],
  );

  const saveCopy = useCallback(
    (sourceId: string, mode: 'copy' | 'export') => {
      if (info) {
        step('Saving…', () => saveFileCopy({notePath: info.notePath, pageCount: info.pageCount, sourceId, mode}), 'The copy could not be saved.');
      }
    },
    [info, step],
  );

  const unlink = useCallback(
    (file: LinkedFile) => {
      step(
        'Unlinking…',
        async () => {
          await unlinkFile(file.record);
          setConfirm(null);
          return 'Unlinked: the note keeps its text, the file stays as it is.';
        },
        'Could not unlink the file.',
      );
    },
    [step],
  );

  const restoreTitles = useCallback(() => {
    if (info) {
      step('Restoring the titles…', () => restoreNoteTitles(info.notePath, info.pageCount), 'Could not restore the titles.');
    }
  }, [info, step]);

  const folderPath = note?.folder?.folder.path ?? null;
  const ordered = !!note?.folder?.folder.ordered;

  const addFiles = useCallback(
    (names: string[]) => {
      if (!info || !folderPath || names.length === 0) {
        return;
      }
      step(
        'Adding the files…',
        async () => {
          await setFilesLeftOut(info.notePath, names, false);
          const result = await addLinkedFiles(names.map(name => `${folderPath}/${name}`));
          setAdded(true);
          const next = ordered
            ? 'Move them to their place with the lasso, then open Manuscript again; Update file then writes index.txt.'
            : 'Open Manuscript again to see them.';
          return {kind: 'notice', text: `${result.message} ${next}`};
        },
        'The files could not be added.',
      );
    },
    [folderPath, info, ordered, step],
  );

  const leaveOut = useCallback(
    (names: string[], leave: boolean) => {
      if (info) {
        step(
          leave ? 'Leaving out…' : 'Taking back…',
          async () => {
            await setFilesLeftOut(info.notePath, names, leave);
            return null;
          },
          'Could not change the files left out.',
        );
      }
    },
    [info, step],
  );

  const setOrdered = useCallback(
    (next: boolean) => {
      if (info) {
        step(
          'Saving…',
          async () => {
            await setFolderOrdered(info.notePath, next);
            return next
              ? 'Ordered: Update file writes the note\'s order to index.txt.'
              : 'Unordered: index.txt is no longer written (the file stays).';
          },
          'Could not change the folder.',
        );
      }
    },
    [info, step],
  );

  const rewriteIndex = useCallback(() => run({}, true), [run]);

  return {
    note,
    toWrite: filesToWrite(note),
    indexStale: indexToWrite(note),
    added,
    addFiles,
    leaveOut,
    setOrdered,
    rewriteIndex,
    finding,
    busy,
    status,
    clearStatus: useCallback(() => setStatus(null), [setStatus]),
    progress,
    warnings,
    alsoUpdate,
    setAlsoUpdate,
    confirm,
    answer,
    refind,
    follow,
    whenFollowed,
    write,
    saveCopy,
    unlink,
    restoreTitles,
  };
}
