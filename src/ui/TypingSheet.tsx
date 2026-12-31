/**
 * A sheet to type on (technical-design-typing-screen.md §4.2): a text field about as high as its
 * text, seen through a window that never scrolls. The text stands still
 * while the cursor is in sight; when it leaves, the sheet turns once (`domain/typingSheet.ts`).
 *
 * Fast typing needs little work per key: React doesn't hold the text (`defaultValue`), the field grows
 * a few lines at a time, and nothing is looked for while the last line is in sight. The cursor's
 * line is the field's last one while typing at the end; elsewhere a hidden copy of the text up to
 * the cursor is laid out after a short pause to find it.
 */
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Keyboard, StyleSheet, Text, TextInput, View} from 'react-native';
import {firstTop, turnedTop} from '../domain/typingSheet';
import {requestEinkRefresh} from '../utils/screenRefresh';
import {typingPace} from '../utils/typingPace';
import {COLORS, FONT, LINE_HEIGHT, SPACING} from './theme';

interface Props {
  /** The text the field starts with. */
  text: string;
  /** The field's name for screen readers. */
  name: string;
  onChangeText: (text: string) => void;
  /** After a turn: the text of the field that is above the sheet now. */
  onTurned: (above: string) => void;
  disabled?: boolean;
}

const LINE = LINE_HEIGHT.large;
/** The field grows this many lines at a time and always has one free, so it never scrolls inside itself. */
const GROW_LINES = 4;
/** A cursor moved with the keys is looked for this long after the first key. */
const LOOK_AFTER_MS = 250;
/** Counts as a line of its own where the text ends with a line break. */
const CURSOR = '\u200b';

export default function TypingSheet({text, name, onChangeText, onTurned, disabled = false}: Props): React.JSX.Element {
  const [height, setHeight] = useState(0);
  /** The part of the window the on-screen keyboard covers. */
  const [covered, setCovered] = useState(0);
  const [lines, setLines] = useState<number | null>(null);
  const [top, setTop] = useState<number | null>(null);
  /** The text up to the cursor, while its line is looked for. */
  const [probe, setProbe] = useState<string | null>(null);
  const now = useRef({text, cursor: text.length});
  const looking = useRef<ReturnType<typeof setTimeout> | null>(null);
  const field = useRef<TextInput>(null);
  const windowRef = useRef<View>(null);
  const room = Math.max(1, Math.floor((height - covered) / LINE));

  const atEnd = () => now.current.cursor >= now.current.text.length;
  const lastLine = lines === null ? null : lines - 1;

  /** Shows the cursor's line. */
  const show = useCallback(
    (line: number) => setTop(current => (current === null ? firstTop(line, room) : turnedTop(current, line, room))),
    [room],
  );
  const measured = height > 0 && lastLine !== null;
  useEffect(() => {
    if (measured && atEnd()) {
      show(lastLine as number);
    }
  }, [lastLine, measured, show]);

  // A turn: what is above is told, and e-ink draws the sheet anew.
  const shown = useRef<number | null>(null);
  useEffect(() => {
    if (top !== null && shown.current !== null && shown.current !== top) {
      setProbe(now.current.text.slice(0, now.current.cursor));
    }
    shown.current = top;
    requestEinkRefresh();
  }, [top]);

  useEffect(
    () => () => {
      if (looking.current) {
        clearTimeout(looking.current);
      }
    },
    [],
  );
  const inSight = (line: number | null) => line !== null && top !== null && line >= top && line < top + room;
  const look = () => {
    if (atEnd() && inSight(lastLine)) {
      return;
    }
    looking.current ??= setTimeout(() => {
      looking.current = null;
      if (!atEnd()) {
        setProbe(now.current.text.slice(0, now.current.cursor));
      } else if (lastLine !== null) {
        show(lastLine);
      }
    }, LOOK_AFTER_MS);
  };

  useEffect(() => {
    const opened = Keyboard.addListener('keyboardDidShow', event => {
      windowRef.current?.measureInWindow((_x, y, _width, high) => setCovered(Math.max(0, y + high - event.endCoordinates.screenY)));
    });
    const closed = Keyboard.addListener('keyboardDidHide', () => setCovered(0));
    return () => {
      opened.remove();
      closed.remove();
    };
  }, []);

  const [paceKey] = useState(() =>
    typingPace(done => {
      field.current?.measure(() => done());
    }),
  );

  // The cursor starts at the text's end.
  useEffect(() => {
    field.current?.setSelection?.(text.length, text.length);
    // Only when the field opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const found = (laidOut: string[]) => {
    setProbe(null);
    if (top === null) {
      return;
    }
    const next = turnedTop(top, laidOut.length - 1, room);
    setTop(next);
    onTurned(laidOut.slice(0, next).join(''));
  };

  const first = top ?? 0;
  return (
    <View ref={windowRef} style={styles.window} onLayout={event => setHeight(event.nativeEvent.layout.height)}>
      <View style={[styles.sheet, {height: room * LINE}]}>
        <View style={[styles.column, {top: -first * LINE}]}>
          <TextInput
            ref={field}
            style={[styles.text, styles.field, {height: Math.ceil(((lines ?? 1) + 1) / GROW_LINES) * GROW_LINES * LINE}]}
            defaultValue={text}
            onChangeText={next => {
              now.current.text = next;
              paceKey();
              onChangeText(next);
            }}
            onContentSizeChange={event => setLines(Math.max(1, Math.round(event.nativeEvent.contentSize.height / LINE)))}
            onSelectionChange={event => {
              now.current.cursor = event.nativeEvent.selection.end;
              look();
            }}
            editable={!disabled}
            multiline
            autoFocus
            // Checking the spelling is work after every word.
            autoCorrect={false}
            importantForAutofill="no"
            scrollEnabled={false}
            textAlignVertical="top"
            accessibilityLabel={name}
          />
          {probe !== null ? (
            <Text key={`${probe.length}`} style={[styles.text, styles.probe]} onTextLayout={event => found(event.nativeEvent.lines.map(line => line.text))}>
              {`${probe}${CURSOR}`}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  window: {
    flex: 1,
    overflow: 'hidden',
    marginHorizontal: SPACING.xl,
    marginVertical: SPACING.md,
  },
  sheet: {
    overflow: 'hidden',
  },
  column: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  text: {
    fontSize: FONT.large,
    lineHeight: LINE,
    color: COLORS.text,
    includeFontPadding: false,
    padding: 0,
  },
  field: {
    borderWidth: 0,
  },
  probe: {
    position: 'absolute',
    left: 0,
    right: 0,
    opacity: 0,
  },
});
