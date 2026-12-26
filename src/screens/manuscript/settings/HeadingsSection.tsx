/**
 * Settings → Layout → Headings (technical-design-headings-and-layout-tab.md §6): per level the font
 * size, whether it gets a NOTE title and whether it starts a new page, with the paragraph's size below;
 * bold headings, the level of a textbox under a title without #s, Restore titles, Read the outline
 * again. Every change is kept at once; the default level reads the outline again.
 */
import React, {useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {HEADING_LEVELS, type HeadingLevel} from '../../../domain/headingText';
import {headingsAreBold, withHeadingsBold, withStyleFontSize, type TextboxImportSettings} from '../../../domain/importSettings';
import type {PageLayout} from '../../../domain/pageLayout';
import {getSettings, updateSettings} from '../../../storage/settingsFile';
import Checkbox from '../../../ui/Checkbox';
import NumberField from '../../../ui/NumberField';
import PillButton from '../../../ui/PillButton';
import TextChoices from '../../../ui/TextChoices';
import {COLORS, FONT, SPACING} from '../../../ui/theme';
import type {LinkedFiles} from '../useLinkedFiles';
import type {Outline} from '../outline/useOutline';
import {Hint, Row, Section} from './SettingsParts';

const MIN_FONT = 8;
const MAX_FONT = 200;
const STYLE_KEY = {1: 'heading1', 2: 'heading2', 3: 'heading3'} as const;

interface Props {
  outline: Outline;
  source: LinkedFiles;
  layout: PageLayout;
  onLayout: (layout: PageLayout) => void;
  styles: TextboxImportSettings;
  onStyles: (styles: TextboxImportSettings) => void;
}

/** The levels with this one switched on or off, in order. */
function withLevel(levels: number[], level: HeadingLevel, on: boolean): HeadingLevel[] {
  return HEADING_LEVELS.filter(item => (item === level ? on : levels.includes(item)));
}

export default function HeadingsSection({outline, source, layout, onLayout, styles, onStyles}: Props): React.JSX.Element {
  const [settings, setSettings] = useState(getSettings().outline);
  const change = (next: typeof settings) => {
    updateSettings(current => ({...current, outline: next}));
    setSettings(next);
  };
  const size = (key: 'paragraph' | 'heading1' | 'heading2' | 'heading3', label: string) => (
    <NumberField
      label={label}
      showLabel={false}
      value={styles.structure[key].fontSize}
      min={MIN_FONT}
      max={MAX_FONT}
      width={84}
      onChange={n => onStyles(withStyleFontSize(styles, key, n))}
    />
  );
  return (
    <Section title="Headings">
      <View>
        <TableRow cells={['Level', 'Size', 'NOTE title', 'New page before'].map(title => <Hint key={title}>{title}</Hint>)} />
        {HEADING_LEVELS.map(level => {
          const mark = '#'.repeat(level);
          return (
            <TableRow
              key={level}
              cells={[
                <Text style={tableStyles.level}>{mark}</Text>,
                size(STYLE_KEY[level], `${mark} size`),
                <Checkbox
                  label=""
                  accessibilityLabel={`NOTE title for ${mark}`}
                  checked={settings.titleLevels.includes(level)}
                  onChange={on => change({...settings, titleLevels: withLevel(settings.titleLevels, level, on)})}
                />,
                <Checkbox
                  label=""
                  accessibilityLabel={`New page before ${mark}`}
                  checked={layout.breakBefore.includes(level)}
                  onChange={on => onLayout({...layout, breakBefore: withLevel(layout.breakBefore, level, on)})}
                />,
              ]}
            />
          );
        })}
        <TableRow cells={[<Text style={tableStyles.level}>Paragraph</Text>, size('paragraph', 'Paragraph size'), null, null]} />
      </View>
      <Checkbox label="Bold headings" checked={headingsAreBold(styles)} onChange={bold => onStyles(withHeadingsBold(styles, bold))} />
      <Hint>
        NOTE titles put a heading into the note’s table of contents. Restore titles puts them right on every page now;
        Apply does it on the pages it changes.
      </Hint>
      <TextChoices
        caption="A textbox under a title you made is a heading of level"
        size="small"
        choices={HEADING_LEVELS.map(level => ({key: level, label: '#'.repeat(level)}))}
        value={settings.defaultHeadingLevel}
        onChange={level => {
          change({...settings, defaultHeadingLevel: level as HeadingLevel});
          outline.clear();
        }}
      />
      <Row>
        <PillButton size="small" label="Restore titles" disabled={source.busy} onPress={source.restoreTitles} />
        <PillButton
          size="small"
          label="Read the outline again"
          disabled={outline.loading || outline.plan.length > 0}
          onPress={outline.clear}
        />
      </Row>
    </Section>
  );
}

/** One line of the table: level, size, NOTE title, new page. */
function TableRow({cells}: {cells: React.ReactNode[]}): React.JSX.Element {
  return (
    <View style={tableStyles.row}>
      {cells.map((cell, index) => (
        <View key={index} style={tableStyles.cell}>
          {cell}
        </View>
      ))}
    </View>
  );
}

const tableStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: SPACING.xs,
  },
  cell: {
    flex: 1,
  },
  level: {
    fontSize: FONT.medium,
    fontWeight: '700',
    color: COLORS.text,
  },
});
