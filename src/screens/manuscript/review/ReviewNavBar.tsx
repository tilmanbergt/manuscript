/**
 * The footer's navigation in the Review, the same in both modes (technical-design-page-review.md
 * §6, §18): ‹ Page › turns every page, ‹ Edits › goes to the previous or next page with changes or
 * To decide items.
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import PillButton from '../../../ui/PillButton';
import {COLORS, FONT, SPACING} from '../../../ui/theme';
import type {ReviewNav} from './useReviewNav';

export default function ReviewNavBar({nav, disabled}: {nav: ReviewNav; disabled: boolean}): React.JSX.Element {
  return (
    <View style={styles.row}>
      <Pair
        label="Page"
        onPrevious={() => nav.turnPage(-1)}
        onNext={() => nav.turnPage(1)}
        previousOff={disabled || nav.page <= 0}
        nextOff={disabled || nav.page >= nav.pageCount - 1}
      />
      <Pair
        label="Edits"
        onPrevious={() => nav.stepEdits(-1)}
        onNext={() => nav.stepEdits(1)}
        previousOff={disabled || !nav.canStepEdits(-1)}
        nextOff={disabled || !nav.canStepEdits(1)}
      />
    </View>
  );
}

function Pair({
  label,
  onPrevious,
  onNext,
  previousOff,
  nextOff,
}: {
  label: string;
  onPrevious: () => void;
  onNext: () => void;
  previousOff: boolean;
  nextOff: boolean;
}): React.JSX.Element {
  return (
    <View style={styles.pair}>
      <PillButton size="small" label="‹" accessibilityLabel={`Previous ${label === 'Page' ? 'page' : 'page with edits'}`} onPress={onPrevious} disabled={previousOff} />
      <Text style={styles.label}>{label}</Text>
      <PillButton size="small" label="›" accessibilityLabel={`Next ${label === 'Page' ? 'page' : 'page with edits'}`} onPress={onNext} disabled={nextOff} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.base,
  },
  pair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  label: {
    fontSize: FONT.small,
    color: COLORS.text,
  },
});
