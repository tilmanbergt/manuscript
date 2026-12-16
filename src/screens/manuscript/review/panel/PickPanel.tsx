/**
 * Pick a mark, the preview (technical-design-pick-mark-in-review.md §3): what the picked mark makes
 * of the text - "Text ? replaces "quickly"" or "Text ? goes in here" - and the text as it will read,
 * the struck words crossed out and the new text bold, then Link · Pick another · Cancel. Link writes
 * to the note at once, as Select mark does; Adjust… is on the change once it is linked.
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {pickResult, type PickCandidate} from '../../../../domain/marks/pickCandidates';
import MarkSign from '../../../../ui/MarkSign';
import TextLink from '../../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../../ui/theme';
import {partStyles} from './changeParts';

interface Props {
  /** The text's name in the To decide list ("Text ?"). */
  name: string;
  candidate: PickCandidate;
  /** The text as read so far; empty while it is read. */
  insert: string;
  busy: boolean;
  onLink: () => void;
  onPickAnother: () => void;
  onCancel: () => void;
}

export default function PickPanel({name, candidate, insert, busy, onLink, onPickAnother, onCancel}: Props): React.JSX.Element {
  const result = pickResult(candidate, insert || '…');
  const title = candidate.kind === 'replacement' && result.removed.trim() ? `${name} replaces "${result.removed.trim()}"` : `${name} goes in here`;
  return (
    <View style={styles.panel}>
      <View style={styles.head}>
        <MarkSign sign={{type: 'number', label: '?'}} size={22} filled />
        <Text style={styles.title}>{title}</Text>
      </View>
      <Text style={partStyles.hint}>Reads</Text>
      <Text style={partStyles.text} numberOfLines={4}>
        {result.before}
        {result.removed ? <Text style={styles.removed}>{result.removed}</Text> : null}
        <Text style={styles.inserted}>{result.inserted}</Text>
        {result.after}
      </Text>
      <Text style={partStyles.hint}>Link puts its number at the text and at the mark in the note.</Text>
      <View style={styles.actions}>
        <View style={partStyles.links}>
          <TextLink label="Link" onPress={onLink} disabled={busy} />
          <TextLink label="Pick another" onPress={onPickAnother} disabled={busy} />
          <TextLink label="Cancel" onPress={onCancel} disabled={busy} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    gap: SPACING.sm,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  title: {
    flex: 1,
    fontSize: FONT.medium,
    fontWeight: '600',
    color: COLORS.text,
  },
  removed: {
    textDecorationLine: 'line-through',
  },
  inserted: {
    fontWeight: '700',
  },
  actions: {
    marginTop: 'auto',
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
});
