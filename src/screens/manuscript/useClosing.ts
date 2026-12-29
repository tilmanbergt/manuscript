/**
 * Leaving the card while the note is still being written (technical-design-note-model.md §8.7): what
 * the pen writes meanwhile would be lost with NOTE's reload, so the card says "Saving…" and closes by
 * itself when everything is written. It stays when a change was refused, to say so. A write NOTE never
 * answers doesn't hold the user: after a while there is "Close anyway".
 */
import {useCallback, useEffect, useRef, useState} from 'react';
import {isWriting, onNoteChange, whenWritten} from '../../actions/note/changeNote';
import type {FrameStatus} from '../../ui/frameStatus';

export interface Closing {
  /** Closes the card as soon as the note is written; `first` runs right before (going to a page). When it fails the card stays. */
  leave: (first?: () => Promise<void>) => void;
  /** What the bottom row says while the card waits. */
  progress: string | null;
  /** When the wait gets long: what could be lost, and Close anyway. */
  status: FrameStatus | null;
}

export const CLOSE_ANYWAY_MS = 20_000;

/** `whenFollowed`: when the linked files have followed what was written. */
export function useClosing(notePath: string | null, whenFollowed: () => Promise<void>, onClose: () => void): Closing {
  const [waiting, setWaiting] = useState<'no' | 'short' | 'long'>('no');
  /** The last leaving asked for; none once a change was refused. */
  const asked = useRef<object | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  const stay = useCallback(() => {
    asked.current = null;
    setWaiting('no');
  }, []);

  useEffect(() => stay, [stay]);
  useEffect(() => onNoteChange(event => event.kind === 'failed' && event.notePath === notePath && stay()), [notePath, stay]);
  useEffect(() => {
    if (waiting !== 'short') {
      return;
    }
    const timer = setTimeout(() => setWaiting('long'), CLOSE_ANYWAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  const leave = useCallback(
    (first: () => Promise<void> = async () => undefined) => {
      const mine = {};
      asked.current = mine;
      const go = () => {
        if (asked.current === mine) {
          first().then(() => close.current(), stay);
        }
      };
      if (isWriting()) {
        setWaiting('short');
        void (async () => {
          do {
            await whenWritten();
            await whenFollowed();
          } while (isWriting());
          go();
        })();
      } else {
        go();
      }
    },
    [stay, whenFollowed],
  );

  const status: FrameStatus | null =
    waiting !== 'long'
      ? null
      : {
          kind: 'error',
          text: 'NOTE is still writing. What you write with the pen before it is done may be lost.',
          action: {label: 'Close anyway', onPress: () => close.current()},
          // Put away: the card goes on waiting, and says so again after a while.
          onDismiss: () => setWaiting('short'),
        };
  return {leave, progress: waiting === 'no' ? null : 'Saving, then closing…', status};
}
