/**
 * How the page view draws text pieces (technical-design-page-review.md §17): new text bold, swapped
 * words italic, text still being read grey and italic, underlines beside removed text. Shared by
 * the page's paragraphs and its To decide list, so new text looks the same in both.
 */
import React from 'react';
import {StyleSheet, Text} from 'react-native';
import type {DrawnSegment} from '../../../domain/pageView/marginSigns';
import {COLORS} from '../../../ui/theme';

export function renderView(segments: DrawnSegment[]): React.ReactNode {
  return segments.map((segment, index) => (
    <Text
      key={index}
      style={[
        segment.style === 'inserted' ? styles.bold : null,
        segment.style === 'moved' ? styles.italic : null,
        segment.style === 'muted' ? styles.muted : null,
        segment.underline ? styles.underline : null,
      ]}>
      {segment.text}
    </Text>
  ));
}

const styles = StyleSheet.create({
  bold: {
    fontWeight: '700',
  },
  italic: {
    fontStyle: 'italic',
  },
  muted: {
    color: COLORS.muted,
    fontStyle: 'italic',
  },
  underline: {
    textDecorationLine: 'underline',
  },
});
