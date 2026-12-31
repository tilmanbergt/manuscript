/**
 * Typing on the card (technical-design-typing-screen.md §4, §5): where it can start, the typing that
 * is open, and the words that come back when NOTE refuses them. The text itself is in the typing
 * screen until Apply, then in the change; nothing is stored.
 */
import {useCallback, useEffect, useRef, useState} from 'react';
import {commitChange, onNoteChange, type NoteChange} from '../../../actions/note/changeNote';
import {typingChange, typingObstacle, typingOutcome} from '../../../actions/typing';
import {typedParagraphs, type TypedText} from '../../../domain/typedText';
import {editInTheWay, pageOfStart, surroundingsOf, typedAtStart, type TypingStart, type TypingSurroundings, type TypingWait} from '../../../domain/typingStart';
import {userMessage} from '../../../domain/userMessage';
import {logWarn} from '../../../utils/log';
import type {Outline} from '../outline/useOutline';
import type {ManuscriptReview} from '../useManuscriptReview';

export type TypingSession = {
  /** One per opening, for the screen's key. */
  id: number;
  start: TypingStart;
  /** What the note holds there, and what the field starts with: more when words came back. */
  before: TypedText;
  typed: TypedText;
  around: TypingSurroundings;
  /** Why the words came back. */
  error: string | null;
};

/** What the Review offers at a place: to type, or what that waits for. */
export type TypingOffer = {
  disabled: boolean;
  wait: TypingWait | null;
  refused: string | null;
  /** Opens the typing screen; tells whether it did. */
  begin: () => Promise<boolean>;
};

export type TypingOutcome = Awaited<ReturnType<typeof typingOutcome>>;

export interface Typing {
  session: TypingSession | null;
  offer: (start: TypingStart) => TypingOffer;
  /** Makes the change; tells why when it can't be made. */
  apply: (typed: TypedText) => Promise<string | null>;
  close: () => void;
  /** Where the text would go now. */
  outcome: (typed: TypedText) => Promise<TypingOutcome | null>;
}

/** The page's last paragraph and the place under it say the same. */
const placeOf = (start: TypingStart): string => (start.kind === 'page' ? `page ${start.page}` : start.block.key);

export function useTyping(review: ManuscriptReview, outline: Outline): Typing {
  const notePath = review.note?.notePath ?? null;
  const {blocks} = outline;
  /** The first is open; words that came back meanwhile wait behind it. */
  const [sessions, setSessions] = useState<TypingSession[]>([]);
  const [refused, setRefused] = useState<{place: string; text: string} | null>(null);
  const [checking, setChecking] = useState(false);
  const count = useRef(0);
  const session = sessions[0] ?? null;
  const close = useCallback(() => setSessions(current => current.slice(1)), []);

  /** Text on its way to the note, by its change. */
  const sent = useRef(new Map<NoteChange, TypingSession>());
  useEffect(
    () =>
      onNoteChange(event => {
        if (event.kind === 'written') {
          sent.current.delete(event.change);
        }
        if (event.kind === 'failed') {
          const back = event.lost.flatMap(change => {
            const was = sent.current.get(change);
            sent.current.delete(change);
            return was ? [{...was, id: ++count.current, error: event.message}] : [];
          });
          if (back.length > 0) {
            setSessions(current => [...current, ...back]);
          }
        }
      }),
    [],
  );

  const begin = async (start: TypingStart): Promise<boolean> => {
    if (!notePath || !blocks || checking) {
      return false;
    }
    setChecking(true);
    setRefused(null);
    try {
      const obstacle = await typingObstacle(notePath, start);
      if (obstacle) {
        setRefused({place: placeOf(start), text: obstacle});
        return false;
      }
      const typed = typedAtStart(start);
      const opened = {id: ++count.current, start, before: typed, typed, around: surroundingsOf(blocks, start), error: null};
      setSessions(current => [...current, opened]);
      return true;
    } catch (error) {
      logWarn('Typing', 'not started', error);
      setRefused({place: placeOf(start), text: userMessage(error, 'Could not check the page.')});
      return false;
    } finally {
      setChecking(false);
    }
  };

  const offer = (start: TypingStart): TypingOffer => {
    const page = review.pages[pageOfStart(start)];
    return {
      disabled: page?.state !== 'read' || review.busy || review.loading || outline.busy || checking,
      wait: page?.state === 'read' ? editInTheWay(page.preview, start) : null,
      refused: refused?.place === placeOf(start) ? refused.text : null,
      begin: () => begin(start),
    };
  };

  const apply = async (typed: TypedText): Promise<string | null> => {
    if (!notePath || !session) {
      return 'The note is not open any more.';
    }
    const change = typingChange(notePath, session.start, typedParagraphs(typed));
    // Before it is made: NOTE's answer can come at once.
    sent.current.set(change, {...session, typed});
    try {
      await commitChange(change);
      close();
      return null;
    } catch (error) {
      sent.current.delete(change);
      logWarn('Typing', 'change not made', error);
      return userMessage(error, change.failure);
    }
  };

  const outcome = async (typed: TypedText) => (notePath && session ? typingOutcome(notePath, session.start, typedParagraphs(typed)) : null);

  return {session, offer, apply, close, outcome};
}
