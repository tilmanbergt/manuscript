/**
 * The Review's header line for both modes (technical-design-page-review.md §2.1, §3, §6): on the
 * left "‹ Page" back to the page view when the List was opened by a tap, then "Reading page n…"
 * while ‹ Edits › waits, then the short links "Read n ›" (while pages are unread), "Outline ›" and
 * "Note ›", and on the right the quiet switch List · Page (§19: page number and counts are not
 * repeated here).
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import type {ReviewMode} from '../../../domain/settingsModel';
import TextChoices from '../../../ui/TextChoices';
import TextLink from '../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../ui/theme';

interface Props {
  mode: ReviewMode;
  onMode: (mode: ReviewMode) => void;
  text: string;
  /** Set in the List opened by a tap on the page: back to that page. */
  onBackToPage?: (() => void) | null;
  /** "Read n ›" while pages are unread. */
  onReadAll?: {label: string; onPress: () => void} | null;
  /** "Outline ›": the Outline with the paragraph shown. */
  onOutline?: {label: string; onPress: () => void} | null;
  /** Closes the card and opens the page in NOTE. */
  onOpenInNote?: (() => void) | null;
  disabled?: boolean;
}

export default function ReviewModeBar({
  mode,
  onMode,
  text,
  onBackToPage,
  onReadAll,
  onOutline,
  onOpenInNote,
  disabled = false,
}: Props): React.JSX.Element {
  return (
    <View style={styles.row}>
      {onBackToPage ? <TextLink label="‹ Page" onPress={onBackToPage} disabled={disabled} /> : null}
      {text ? (
        <Text style={styles.text} numberOfLines={1}>
          {text}
        </Text>
      ) : null}
      <View style={styles.spacer} />
      {onReadAll ? <TextLink label={onReadAll.label} onPress={onReadAll.onPress} disabled={disabled} /> : null}
      {onOutline ? <TextLink label={onOutline.label} onPress={onOutline.onPress} disabled={disabled} /> : null}
      {onOpenInNote ? <TextLink label="Note ›" accessibilityLabel="Open this page in the note" onPress={onOpenInNote} disabled={disabled} /> : null}
      <TextChoices<ReviewMode>
        size="small"
        accessibilityLabel="Review mode"
        choices={[
          {key: 'list', label: 'List'},
          {key: 'page', label: 'Page'},
        ]}
        value={mode}
        onChange={onMode}
        disabled={disabled}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    marginHorizontal: SPACING.xl,
    marginTop: SPACING.sm,
    minHeight: 44,
  },
  text: {
    flexShrink: 1,
    fontSize: FONT.small,
    color: COLORS.text,
  },
  spacer: {
    flex: 1,
  },
});
