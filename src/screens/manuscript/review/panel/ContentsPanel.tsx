/**
 * The contents in the Review's panel (technical-design-page-workspace.md §1, canvas C15), opened
 * by the footer's contents button: the note's files and headings (or its pages by their first
 * words), each with its page and the edits waiting in it. A tap shows that page and keeps the
 * contents open; the line of the page shown is bold. Long contents page with Earlier / Later.
 */
import React, {useEffect, useMemo, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {contentsList} from '../../../../domain/pageView/contentsList';
import TextLink from '../../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../../ui/theme';
import type {Outline} from '../../outline/useOutline';
import {partStyles} from './changeParts';

const ROWS = 12;

interface Props {
  outline: Outline;
  /** The page shown. */
  page: number;
  disabled: boolean;
  onPage: (page: number) => void;
}

export default function ContentsPanel({outline, page, disabled, onPage}: Props): React.JSX.Element {
  const {blocks, loading, load} = outline;
  useEffect(() => {
    if (!blocks) {
      load();
    }
  }, [blocks, load]);
  const lines = useMemo(() => (blocks ? contentsList(blocks) : []), [blocks]);
  // The line the page shown belongs to: the last one starting on it or before.
  const here = lines.reduce((found, line, index) => (line.page <= page ? index : found), -1);
  const [start, setStart] = useState<number | null>(null);
  const first = start ?? Math.max(0, Math.min(here - Math.floor(ROWS / 2), lines.length - ROWS));
  useEffect(() => setStart(null), [blocks]);

  if (!blocks) {
    return <Text style={partStyles.hint}>{loading ? 'Reading the outline…' : 'No contents yet.'}</Text>;
  }
  if (lines.length === 0) {
    return <Text style={partStyles.hint}>This note has no text yet.</Text>;
  }
  const shown = lines.slice(first, first + ROWS);
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Contents</Text>
      {first > 0 ? (
        <View style={partStyles.links}>
          <TextLink label="‹ Earlier" onPress={() => setStart(Math.max(0, first - ROWS))} disabled={disabled} />
        </View>
      ) : null}
      {shown.map((line, index) => (
        <Pressable
          key={line.key}
          accessibilityRole="button"
          accessibilityLabel={`${line.title}, page ${line.page + 1}`}
          disabled={disabled}
          onPress={() => onPage(line.page)}
          style={[styles.row, {paddingLeft: line.depth * SPACING.base}]}>
          <Text style={[styles.line, first + index === here ? styles.here : null]} numberOfLines={1}>
            {line.title}
          </Text>
          <Text style={styles.page}>{line.edits > 0 ? `${line.edits} ✎  ${line.page + 1}` : `${line.page + 1}`}</Text>
        </Pressable>
      ))}
      {first + ROWS < lines.length ? (
        <View style={partStyles.links}>
          <TextLink label="Later ›" onPress={() => setStart(first + ROWS)} disabled={disabled} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: SPACING.xs,
  },
  title: {
    fontSize: FONT.medium,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: SPACING.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    gap: SPACING.sm,
  },
  line: {
    flex: 1,
    fontSize: FONT.small,
    color: COLORS.text,
  },
  here: {
    fontWeight: '700',
  },
  page: {
    fontSize: FONT.small,
    color: COLORS.muted,
  },
});
