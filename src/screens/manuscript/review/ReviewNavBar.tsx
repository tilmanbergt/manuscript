/**
 * The footer's navigation in the Review (technical-design-page-review.md §6, §18;
 * technical-design-page-workspace.md §1): the contents button opens or closes the contents in the
 * panel, ‹ 3 / 12 › turns every page and shows where you are, ‹ Edits › goes to the previous or
 * next page with changes or To decide items.
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import PillButton from '../../../ui/PillButton';
import {COLORS, FONT, SPACING} from '../../../ui/theme';
import type {ReviewNav} from './useReviewNav';

export default function ReviewNavBar({nav, disabled}: {nav: ReviewNav; disabled: boolean}): React.JSX.Element {
  const contentsOpen = nav.subject?.kind === 'contents';
  return (
    <View style={styles.row}>
      <PillButton
        size="small"
        label="☰"
        accessibilityLabel={contentsOpen ? 'Close the contents' : 'Contents'}
        onPress={() => (contentsOpen ? nav.close() : nav.open({kind: 'contents'}))}
        disabled={disabled}
      />
      <Pair
        label={`${nav.page + 1} / ${Math.max(1, nav.pageCount)}`}
        what="page"
        onPrevious={() => nav.turnPage(-1)}
        onNext={() => nav.turnPage(1)}
        previousOff={disabled || nav.page <= 0}
        nextOff={disabled || nav.page >= nav.pageCount - 1}
      />
      <Pair
        label="Edits"
        what="page with edits"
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
  what,
  onPrevious,
  onNext,
  previousOff,
  nextOff,
}: {
  label: string;
  /** What the arrows go to, for screen readers. */
  what: string;
  onPrevious: () => void;
  onNext: () => void;
  previousOff: boolean;
  nextOff: boolean;
}): React.JSX.Element {
  return (
    <View style={styles.pair}>
      <PillButton size="small" label="‹" accessibilityLabel={`Previous ${what}`} onPress={onPrevious} disabled={previousOff} />
      <Text style={styles.label}>{label}</Text>
      <PillButton size="small" label="›" accessibilityLabel={`Next ${what}`} onPress={onNext} disabled={nextOff} />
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
