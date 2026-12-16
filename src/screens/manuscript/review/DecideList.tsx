/**
 * The To decide list under the page's text (technical-design-page-parts-to-decide.md §3.4): a heading,
 * then one block per item - what it is and why in a small line, under it the text it waits to put
 * in, in the page's size and bold like all new text. Drawn as children of the page's text column,
 * so it wraps in the same width and is measured with the text; the page draws the signs beside the
 * blocks and lays the tap areas over them (`PageBody`).
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import type {DecideRow} from '../../../domain/pageView/pageDecide';
import {COLORS, FONT, SPACING} from '../../../ui/theme';
import {renderView} from './flowText';

export const DECIDE_HEADING = 'To decide on this page · not applied with Apply page';

interface Props {
  rows: DecideRow[];
  /** The size of the page's body text now (the list's text follows the page's size). */
  fontSize: number;
  /** Where the heading and each row are in the column. */
  onPlace: (key: string, y: number, height: number) => void;
  /** The key the heading reports under. */
  headingKey: string;
}

export default function DecideList({rows, fontSize, onPlace, headingKey}: Props): React.JSX.Element | null {
  if (rows.length === 0) {
    return null;
  }
  return (
    <>
      <Text style={styles.heading} onLayout={event => onPlace(headingKey, event.nativeEvent.layout.y, event.nativeEvent.layout.height)}>
        {DECIDE_HEADING}
      </Text>
      {rows.map(row => (
        <View key={row.key} style={styles.row} onLayout={event => onPlace(row.key, event.nativeEvent.layout.y, event.nativeEvent.layout.height)}>
          <Text style={styles.head}>{row.head}</Text>
          {row.segments.length > 0 ? <Text style={[styles.text, {fontSize}]}>{renderView(row.segments)}</Text> : null}
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  heading: {
    marginTop: SPACING.lg,
    paddingTop: SPACING.sm,
    borderTopWidth: 2,
    borderTopColor: COLORS.text,
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  row: {
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    minHeight: 44,
  },
  head: {
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  text: {
    color: COLORS.text,
  },
});
