/**
 * The status line of `ScreenFrame` (technical-design-bottom-strip.md §3.2): a message over the lower
 * edge of the screen's body, right above the bottom row, only while there is something to say. It
 * lies over the content, so nothing is laid out again when it comes or goes. A result goes by
 * itself after `RESULT_SHOWN_MS`; everything else stays until its × or its owner takes it away.
 */
import React, {useEffect, useRef} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {FrameStatus} from './frameStatus';
import TextLink from './TextLink';
import {COLORS, FONT, SPACING} from './theme';

export const RESULT_SHOWN_MS = 8000;

interface Props {
  status: FrameStatus;
  /** Left free at the right: an open panel whose buttons must stay in reach. */
  inset?: number;
}

export default function StatusLine({status, inset = 0}: Props): React.JSX.Element {
  const {kind, text, action, onDismiss} = status;
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useEffect(() => {
    if (kind !== 'result') {
      return;
    }
    const timer = setTimeout(() => dismiss.current?.(), RESULT_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [kind, text]);

  return (
    <View style={[styles.line, {right: inset}, inset > 0 && styles.beside]}>
      <Text style={[styles.text, kind === 'error' && styles.error]} numberOfLines={5} accessibilityLiveRegion="polite">
        {text}
      </Text>
      {action ? <TextLink label={action.label} onPress={action.onPress} /> : null}
      {onDismiss ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss the message" onPress={onDismiss} style={styles.dismiss}>
          <Text style={styles.dismissText}>×</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.base,
    paddingLeft: SPACING.xl,
    paddingRight: SPACING.sm,
    paddingVertical: SPACING.xs,
    backgroundColor: COLORS.background,
    borderTopWidth: 1,
    borderTopColor: COLORS.accent,
  },
  /** Beside a panel the line gets the panel's edge. */
  beside: {
    borderRightWidth: 1,
    borderRightColor: COLORS.accent,
  },
  text: {
    flex: 1,
    fontSize: FONT.medium,
    color: COLORS.text,
  },
  error: {
    fontWeight: '700',
  },
  dismiss: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissText: {
    fontSize: FONT.large,
    color: COLORS.text,
  },
});
