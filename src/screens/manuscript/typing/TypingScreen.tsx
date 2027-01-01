/**
 * The typing screen (technical-design-typing-screen.md §4): the section and how the paragraph before
 * ends, then the paragraph typed in, and at the bottom the start of the text that comes next, with its page. Apply writes the text and goes
 * back to the Review, Discard leaves the note as it is; there is no third way out, so nothing typed
 * stays open. The whole screen stays above the keyboard, or the bar the Supernote shows with a
 * Bluetooth one.
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {newPagesName} from '../../../domain/note/plans/typing';
import {followTyped, type TypedText} from '../../../domain/typedText';
import {lastHeadingIn, pageOfStart} from '../../../domain/typingStart';
import PillButton from '../../../ui/PillButton';
import ScreenFrame from '../../../ui/ScreenFrame';
import TypingSheet from '../../../ui/TypingSheet';
import {COLORS, FONT, SPACING} from '../../../ui/theme';
import {logWarn} from '../../../utils/log';
import type {Typing, TypingOutcome, TypingSession} from './useTyping';

/** Where the text goes is worked out this long after the last key, never while typing. */
const OUTCOME_AFTER_MS = 1000;

export default function TypingScreen({typing, session}: {typing: Typing; session: TypingSession}): React.JSX.Element {
  const {start, before, around} = session;
  const page = pageOfStart(start);
  const typed = useRef<TypedText>(session.typed);
  const [changed, setChanged] = useState(session.typed.text !== before.text);
  /** Whether Apply has something to write: under a heading or on an empty page there must be words. */
  const [writes, setWrites] = useState(changed);
  const [asking, setAsking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState(session.error);
  const [section, setSection] = useState(around.section);
  const [outcome, setOutcome] = useState<TypingOutcome | null>(null);

  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastKeyAt = useRef(0);
  const latest = useRef(typing);
  latest.current = typing;
  /** Works out where the text goes, once the keys rest. */
  const workOut = useCallback(() => {
    lastKeyAt.current = Date.now();
    if (timer.current) {
      return;
    }
    // One timer runs for all keys: setting one for each would be work per key.
    const whenResting = () => {
      const left = lastKeyAt.current + OUTCOME_AFTER_MS - Date.now();
      if (left > 0) {
        timer.current = setTimeout(whenResting, left);
        return;
      }
      timer.current = null;
      const asked = typed.current;
      latest.current.outcome(asked).then(
        next => {
          // Typed on meanwhile: the next answer counts.
          if (alive.current && asked === typed.current) {
            setOutcome(next);
          }
        },
        reason => logWarn('Typing', 'place not worked out', reason),
      );
    };
    timer.current = setTimeout(whenResting, OUTCOME_AFTER_MS);
  }, []);
  useEffect(() => {
    alive.current = true;
    if (typed.current !== before) {
      workOut();
    }
    return () => {
      alive.current = false;
      if (timer.current) {
        clearTimeout(timer.current);
      }
    };
  }, [before, workOut]);

  const apply = async () => {
    setApplying(true);
    setError(null);
    const problem = await typing.apply(typed.current);
    if (alive.current && problem) {
      setApplying(false);
      setError(problem);
    }
  };
  const held = applying || asking;

  return (
    <ScreenFrame
      aboveKeyboard
      title={`Page ${page + 1}`}
      actions={[
        {label: 'Discard…', onPress: () => (changed ? setAsking(true) : typing.close()), disabled: held},
        {label: applying ? 'Applying…' : 'Apply', onPress: apply, primary: true, disabled: held || !writes},
      ]}
      status={error ? {kind: 'error', text: error, onDismiss: () => setError(null)} : null}
      footerStart={<NextText next={around.next} outcome={outcome} />}
      screenKey={`typing-${session.id}-${asking}-${section}-${captionOf(around.next, outcome)}`}>
      {section ? (
        <Text style={styles.section} numberOfLines={1}>
          {section}
        </Text>
      ) : null}
      {around.before ? (
        <View style={styles.before}>
          <Text style={styles.beforeText} numberOfLines={2} ellipsizeMode="head">
            {around.before}
          </Text>
        </View>
      ) : null}
      <View style={styles.sheet}>
        <TypingSheet
          text={session.typed.text}
          name={`Text on page ${page + 1}`}
          disabled={applying}
          onChangeText={text => {
            typed.current = followTyped(typed.current, text);
            setChanged(text !== before.text);
            setWrites(text !== before.text && (start.kind === 'in' || /\S/.test(text)));
            workOut();
          }}
          onTurned={above => setSection(lastHeadingIn(above) ?? around.section)}
        />
        {asking ? (
          <View style={styles.ask}>
            <Text style={styles.askTitle}>Discard what you typed?</Text>
            <Text style={styles.askText}>The note stays as it was before you started typing.</Text>
            <View style={styles.askButtons}>
              <PillButton label="Keep typing" onPress={() => setAsking(false)} />
              <PillButton label="Discard" onPress={typing.close} primary />
            </View>
          </View>
        ) : null}
      </View>
    </ScreenFrame>
  );
}

type Next = TypingSession['around']['next'];

/** Where the text that comes next is, and what happens to it. */
function captionOf(next: Next, outcome: TypingOutcome | null): string {
  if (!outcome || outcome.newPages === 0) {
    return next ? `Next on page ${next.page + 1}` : '';
  }
  const pages = newPagesName(outcome).replace(/^the (new page )/, 'a $1');
  if (!next) {
    return `Continues on ${pages}`;
  }
  if (outcome.nextMoves) {
    return `Next · moves to ${pages}`;
  }
  // Pages after the new ones count on.
  return next.page > outcome.page
    ? `Next on page ${next.page + 1 + outcome.newPages} · ${pages} ${outcome.newPages === 1 ? 'comes' : 'come'} before it`
    : `Next on page ${next.page + 1}`;
}

function NextText({next, outcome}: {next: Next; outcome: TypingOutcome | null}): React.JSX.Element {
  return (
    <View style={styles.next}>
      <Text style={styles.nextLine} numberOfLines={1}>
        {captionOf(next, outcome)}
      </Text>
      {(next?.lines ?? []).map((line, index) => (
        <Text key={index} style={styles.nextLine} numberOfLines={1}>
          {line.replace(/\s+/g, ' ')}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginHorizontal: SPACING.xl,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    fontSize: FONT.medium,
    fontWeight: '700',
    color: COLORS.text,
  },
  before: {
    marginHorizontal: SPACING.xl,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  beforeText: {
    fontSize: FONT.small,
    fontStyle: 'italic',
    color: COLORS.muted,
  },
  sheet: {
    flex: 1,
  },
  ask: {
    position: 'absolute',
    left: SPACING.xl,
    right: SPACING.xl,
    top: SPACING.xl,
    gap: SPACING.md,
    padding: SPACING.lg,
    borderWidth: 2,
    borderColor: COLORS.accent,
    backgroundColor: COLORS.background,
  },
  askTitle: {
    fontSize: FONT.large,
    fontWeight: '700',
    color: COLORS.text,
  },
  askText: {
    fontSize: FONT.medium,
    color: COLORS.text,
  },
  askButtons: {
    flexDirection: 'row',
    gap: SPACING.base,
  },
  next: {
    flex: 1,
    paddingVertical: SPACING.sm,
  },
  nextLine: {
    fontSize: FONT.small,
    color: COLORS.muted,
  },
});
