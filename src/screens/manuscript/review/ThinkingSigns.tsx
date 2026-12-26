/**
 * "T1" beside a heading or paragraph with an open thinking page, "+n" for more of them
 * (technical-design-thinking-pages.md §3.4): in the left margin, left of the open paragraph's bar.
 * The whole margin is one tap area already (it opens the paragraph's panel), so a sign needs none.
 */
import React from 'react';
import {StyleSheet, View} from 'react-native';
import {FRAME} from '../../../domain/pageView/pageFrame';
import MarkSign from '../../../ui/MarkSign';

/** The first sign's right edge, clear of the paragraph's bar. */
const RIGHT = FRAME.textLeft - 20;

export default function ThinkingSigns({rows}: {rows: Array<{key: string; top: number; labels: string[]}>}): React.JSX.Element {
  return (
    <>
      {rows.flatMap(row =>
        row.labels.map((label, index) => (
          <View key={`${row.key}:${label}`} style={[styles.sign, {left: RIGHT - FRAME.sign - index * FRAME.step, top: row.top}]}>
            <MarkSign sign={{type: 'number', label}} size={FRAME.sign} filled={false} />
          </View>
        )),
      )}
    </>
  );
}

const styles = StyleSheet.create({
  sign: {
    position: 'absolute',
  },
});
