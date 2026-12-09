/**
 * The Review's header line for both modes (technical-design-page-review.md §2.1, §3): on the left
 * "‹ Page" back to the page view when the List was opened by a tap, then what the line says (the
 * page and its counts in the page view, the List's own header otherwise), page turns in the page
 * view, and on the right the quiet switch List · Page.
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import type {ReviewMode} from '../../../domain/settingsModel';
import PillButton from '../../../ui/PillButton';
import TextChoices from '../../../ui/TextChoices';
import TextLink from '../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../ui/theme';

interface Props {
  mode: ReviewMode;
  onMode: (mode: ReviewMode) => void;
  text: string;
  /** Set in the List opened by a tap on the page: back to that page. */
  onBackToPage?: (() => void) | null;
  /** Page turns, in the page view. */
  onPage?: ((direction: 1 | -1) => void) | null;
  canPrevious?: boolean;
  canNext?: boolean;
  disabled?: boolean;
}

export default function ReviewModeBar({
  mode,
  onMode,
  text,
  onBackToPage,
  onPage,
  canPrevious = false,
  canNext = false,
  disabled = false,
}: Props): React.JSX.Element {
  return (
    <View style={styles.row}>
      {onBackToPage ? <TextLink label="‹ Page" onPress={onBackToPage} disabled={disabled} /> : null}
      {onPage ? (
        <PillButton size="small" label="‹" accessibilityLabel="Previous page" onPress={() => onPage(-1)} disabled={disabled || !canPrevious} />
      ) : null}
      <Text style={styles.text} numberOfLines={1}>
        {text}
      </Text>
      {onPage ? (
        <PillButton size="small" label="›" accessibilityLabel="Next page" onPress={() => onPage(1)} disabled={disabled || !canNext} />
      ) : null}
      <View style={styles.spacer} />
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
