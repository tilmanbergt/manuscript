/**
 * The contents in the Review's panel (technical-design-page-workspace.md §1, canvas C15), opened
 * by the footer's contents button: the note's files and headings (or its pages by their first
 * words), each with its page and the edits waiting in it. A tap shows that page and keeps the
 * contents open; the line of the page shown is bold. The list fills the panel and pages with ‹ ›; it
 * opens on the page shown.
 */
import React, {useEffect, useMemo} from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import {contentsList, type ContentsLine} from '../../../../domain/pageView/contentsList';
import PagedSection from '../../../../ui/PagedSection';
import {COLORS, FONT, SPACING} from '../../../../ui/theme';
import type {Outline} from '../../outline/useOutline';
import {partStyles} from './changeParts';

const ROW_HEIGHT = 40;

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

  if (!blocks) {
    return <Text style={partStyles.hint}>{loading ? 'Reading the outline…' : 'No contents yet.'}</Text>;
  }
  if (lines.length === 0) {
    return <Text style={partStyles.hint}>This note has no text yet.</Text>;
  }
  return (
    <PagedSection<ContentsLine>
      header="Contents"
      rows={lines}
      rowHeight={() => ROW_HEIGHT}
      // Opens on the page shown; a tap on a line or an edit doesn't move the list, new contents do.
      jumpTo={{key: lines.map(line => line.key).join('|'), index: Math.max(0, here)}}
      renderRow={line => (
        <Pressable
          key={line.key}
          accessibilityRole="button"
          accessibilityLabel={`${line.title}, page ${line.page + 1}`}
          disabled={disabled}
          onPress={() => onPage(line.page)}
          style={[styles.row, {paddingLeft: line.depth * SPACING.base}]}>
          <Text style={[styles.line, line === lines[here] ? styles.here : null]} numberOfLines={1}>
            {line.title}
          </Text>
          <Text style={styles.page}>{line.edits > 0 ? `${line.edits} ✎  ${line.page + 1}` : `${line.page + 1}`}</Text>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: ROW_HEIGHT,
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
