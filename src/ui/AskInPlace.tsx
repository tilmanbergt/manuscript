/**
 * A question in place of the buttons that lead to it, before something goes from the page: what
 * will happen, the button that does it, and Cancel. Used for a comment or image that is dropped and
 * for a text that moves to a thinking page.
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import PillButton from './PillButton';
import {COLORS, FONT, RADII, SPACING} from './theme';

interface Props {
  title: string;
  /** The button that does it. */
  yes: string;
  busy: boolean;
  /** What it does isn't known yet: only Cancel answers. */
  waiting?: boolean;
  onYes: () => void;
  onCancel: () => void;
}

export default function AskInPlace({title, yes, busy, waiting = false, onYes, onCancel}: Props): React.JSX.Element {
  return (
    <View style={styles.ask}>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.buttons}>
        <PillButton size="small" label={yes} onPress={onYes} disabled={busy || waiting} />
        <PillButton size="small" label="Cancel" onPress={onCancel} disabled={busy} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ask: {
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderWidth: 2,
    borderColor: COLORS.accent,
    borderRadius: RADII.sm,
  },
  title: {
    fontSize: FONT.medium,
    fontWeight: '700',
    color: COLORS.text,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
});
