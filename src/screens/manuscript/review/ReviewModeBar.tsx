/**
 * The Review's header line for both modes (technical-design-page-review.md §2.1, §3, §6): on the
 * left "‹ Page" back to the page view when the List was opened by a tap, then the page and its
 * counts, then the links "Read n pages" (while pages are unread), "§ <heading> ›" into the Outline and
 * "Open in the note ›", and on
 * the right the quiet switch List · Page.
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
  /** "Read n pages" while pages are unread. */
  onReadAll?: {label: string; onPress: () => void} | null;
  /** The Outline with the paragraph shown: "§ <heading> ›" or "In the Outline ›". */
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
      <Text style={styles.text} numberOfLines={1}>
        {text}
      </Text>
      <View style={styles.spacer} />
      {onReadAll ? <TextLink label={onReadAll.label} onPress={onReadAll.onPress} disabled={disabled} /> : null}
      {onOutline ? <TextLink label={onOutline.label} onPress={onOutline.onPress} disabled={disabled} /> : null}
      {onOpenInNote ? <TextLink label="Open in the note ›" onPress={onOpenInNote} disabled={disabled} /> : null}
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
