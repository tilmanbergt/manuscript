/**
 * Settings → Layout → Font for text (technical-design-fonts-layout.md §3.5): one paged list of the
 * fonts the plugin knows, the chosen one bold with a check mark. A font that can't be used is
 * greyed and does nothing when tapped; its caption says why and what helps. Andika, before it is
 * installed, has its Install button in its row.
 */
import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {chosenFontWarning, fontCaption, isUsable, type FontChoice} from '../../../domain/fontChoices';
import {GLYPH} from '../../../ui/glyphs';
import PagedSection from '../../../ui/PagedSection';
import PillButton from '../../../ui/PillButton';
import {COLORS, FONT, LINE_HEIGHT, SPACING} from '../../../ui/theme';
import type {FontChoicesState} from './useFontChoices';
import {Hint} from './SettingsParts';

/** About how many caption characters fit on one line of the half-width column. */
const CAPTION_CHARS_PER_LINE = 48;

function rowHeight(choice: FontChoice): number {
  const captionLines = Math.max(1, Math.ceil(fontCaption(choice).length / CAPTION_CHARS_PER_LINE));
  return 2 * SPACING.xs + LINE_HEIGHT.medium + captionLines * LINE_HEIGHT.small + 1;
}

interface Props {
  fonts: FontChoicesState;
  chosen: string;
}

export default function FontSection({fonts, chosen}: Props): React.JSX.Element {
  const warning = chosenFontWarning(fonts.choices, chosen);
  return (
    <View style={styles.section}>
      <PagedSection<FontChoice>
        header="Font for text"
        rows={fonts.choices}
        rowHeight={rowHeight}
        viewportContent={fonts.loading ? <Hint>Reading the font folders…</Hint> : undefined}
        renderRow={choice => <FontRow key={choice.path} choice={choice} chosen={choice.path === chosen} fonts={fonts} />}
      />
      {warning ? <Hint>{warning}</Hint> : null}
      {fonts.status ? <Hint>{fonts.status}</Hint> : null}
    </View>
  );
}

function FontRow({choice, chosen, fonts}: {choice: FontChoice; chosen: boolean; fonts: FontChoicesState}): React.JSX.Element {
  const usable = isUsable(choice);
  const greyed = choice.installed && choice.measurable === false;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{selected: chosen, disabled: !usable}}
      accessibilityLabel={`${choice.name}, ${fontCaption(choice)}`}
      onPress={() => fonts.choose(choice)}
      style={[styles.row, {height: rowHeight(choice)}]}>
      <Text style={styles.mark}>{chosen ? GLYPH.chosen : ''}</Text>
      <View style={styles.body}>
        <Text style={[styles.name, chosen && styles.chosen, greyed && styles.greyed]} numberOfLines={1}>
          {choice.name}
        </Text>
        <Text style={[styles.caption, greyed && styles.greyed]}>{fontCaption(choice)}</Text>
      </View>
      {!choice.installed ? (
        <PillButton size="small" label={fonts.installing ? 'Installing…' : 'Install'} disabled={fonts.installing} onPress={fonts.install} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: {
    flex: 1,
    gap: SPACING.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  mark: {
    width: 20,
    fontSize: FONT.medium,
    lineHeight: LINE_HEIGHT.medium,
    color: COLORS.text,
  },
  body: {
    flex: 1,
  },
  name: {
    fontSize: FONT.medium,
    lineHeight: LINE_HEIGHT.medium,
    color: COLORS.text,
  },
  chosen: {
    fontWeight: '700',
  },
  caption: {
    fontSize: FONT.small,
    lineHeight: LINE_HEIGHT.small,
    color: COLORS.muted,
  },
  greyed: {
    color: COLORS.disabled,
  },
});
