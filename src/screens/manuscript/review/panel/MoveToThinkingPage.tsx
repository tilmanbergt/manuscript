/**
 * "Move to a thinking page" for a comment or a paragraph (technical-design-thinking-pages.md §3,
 * boards 2, 2b and 5): a new page or one of the open ones, and what will happen, before anything is
 * written. For an open page its last page is looked at first, as handwriting there means a new page.
 */
import React, {useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {MoveSource} from '../../../../actions/thinkingPages';
import type {OutlineBlock} from '../../../../domain/outlineModel';
import type {TextPlace} from '../../../../domain/thinkingLinks';
import {moveQuestion, type ThinkingPage} from '../../../../domain/thinkingPages';
import {userMessage} from '../../../../domain/userMessage';
import AskInPlace from '../../../../ui/AskInPlace';
import PagedSection from '../../../../ui/PagedSection';
import {COLORS, FONT, SPACING} from '../../../../ui/theme';
import type {Thinking} from '../../thinking/useThinking';

const ROW_HEIGHT = 40;
/** As many pages at once as leave room for the question below them. */
const ROWS = 5;

interface Props {
  thinking: Thinking;
  source: MoveSource;
  /** The paragraph itself, or the one the comment belongs to. */
  place: OutlineBlock | null;
  /** The page the text is on now. */
  from: number;
  onMoved: () => void;
  onCancel: () => void;
}

export default function MoveToThinkingPage({thinking, source, place, from, onMoved, onCancel}: Props): React.JSX.Element {
  const {open, ready, busy} = thinking;
  const [chosen, setChosen] = useState<number | null>(null);
  const target = open.find(page => page.number === chosen) ?? null;
  const [at, setAt] = useState<{number: number; place: TextPlace} | {number: number; error: string} | null>(null);
  const choose = (page: ThinkingPage | null) => {
    setChosen(page?.number ?? null);
    setAt(null);
  };
  const latest = React.useRef({thinking, source});
  latest.current = {thinking, source};
  const number = target?.number ?? null;
  useEffect(() => {
    const page = latest.current.thinking.open.find(item => item.number === number);
    if (!page) {
      return;
    }
    let alive = true;
    latest.current.thinking
      .placeFor(latest.current.source, page)
      .then(
        found => alive && setAt({number: page.number, place: found}),
        error => alive && setAt({number: page.number, error: userMessage(error, 'Could not look at that page.')}),
      );
    return () => {
      alive = false;
    };
  }, [number]);

  if (!ready) {
    return <AskInPlace title="Reading the outline…" yes="Move" busy={false} waiting onYes={() => undefined} onCancel={onCancel} />;
  }
  const known = target && at?.number === target.number ? at : null;
  const waiting = !!target && (!known || 'error' in known);
  const notes = source.kind === 'paragraph' ? (source.block.notes?.comments ?? 0) + (source.block.notes?.images ?? 0) : 0;
  const question = !target
    ? moveQuestion({kind: source.kind, from, target: null, place: null, notes})
    : !known
    ? `Looking at ${target.name}…`
    : 'error' in known
    ? known.error
    : moveQuestion({kind: source.kind, from, target, place: known.place, notes});
  const rows: (ThinkingPage | null)[] = [null, ...open];
  return (
    <View style={styles.move}>
      <PagedSection<ThinkingPage | null>
        header="Move to a thinking page"
        rows={rows}
        rowHeight={() => ROW_HEIGHT}
        viewportHeight={Math.min(rows.length, ROWS) * ROW_HEIGHT}
        renderRow={page => {
          const selected = page === null ? target === null : page.number === target?.number;
          const label = page === null ? `New page: ${thinking.newPage(source, place).name}` : page.name;
          return (
            <Pressable
              key={page?.number ?? 'new'}
              accessibilityRole="radio"
              accessibilityState={{selected, disabled: busy}}
              accessibilityLabel={label}
              disabled={busy}
              onPress={() => choose(page)}
              style={styles.row}>
              <Text style={[styles.label, selected ? styles.selected : null]} numberOfLines={1}>
                {label}
              </Text>
            </Pressable>
          );
        }}
      />
      <AskInPlace
        title={question}
        yes="Move"
        busy={busy}
        waiting={waiting}
        onYes={() => thinking.move(source, place, from, target, onMoved)}
        onCancel={onCancel}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  move: {
    gap: SPACING.sm,
  },
  row: {
    height: ROW_HEIGHT,
    justifyContent: 'center',
  },
  label: {
    fontSize: FONT.small,
    color: COLORS.text,
  },
  selected: {
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});
