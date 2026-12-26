/**
 * Settings → Layout → Clean up layout (technical-design-settings-layout-files.md §2): lays the
 * whole note or one linked file out again with the current layout and styles. Plan clean up checks
 * the pages and says what is in the way; the card's button applies it (after a backup if Settings asks), Cancel
 * forgets it. A file whose divider shares its page with the file before can only be cleaned up as
 * part of the whole note.
 */
import React, {useEffect, useMemo, useState} from 'react';
import {StyleSheet, Text} from 'react-native';
import {fileStartsPage} from '../../../domain/cleanupLayout';
import {getSettings, updateSettings} from '../../../storage/settingsFile';
import Checkbox from '../../../ui/Checkbox';
import {GLYPH} from '../../../ui/glyphs';
import PillButton from '../../../ui/PillButton';
import TextChoices from '../../../ui/TextChoices';
import TextLink from '../../../ui/TextLink';
import {COLORS, FONT} from '../../../ui/theme';
import {CLEANUP_KEY} from '../../../domain/outlinePlan';
import {plural} from '../../../domain/plural';
import type {Outline} from '../outline/useOutline';
import {Hint, Row, Section} from './SettingsParts';

interface Props {
  outline: Outline;
}

export default function CleanupSection({outline}: Props): React.JSX.Element {
  const {blocks, load, loading} = outline;
  useEffect(() => {
    if (!blocks) {
      load();
    }
  }, [blocks, load]);
  const files = useMemo(
    () => (blocks ?? []).filter(block => block.kind === 'file' && block.fileSource && fileStartsPage(blocks ?? [], block.fileSource)),
    [blocks],
  );
  const [scope, setScope] = useState<'note' | 'file'>('note');
  const [allTitles, setAllTitles] = useState(getSettings().outline.cleanupTitles);
  const [fileIndex, setFileIndex] = useState(0);
  const file = files[Math.min(fileIndex, files.length - 1)];
  const planned = outline.plan.some(change => change.kind === 'cleanup');
  const sharing = (blocks ?? []).filter(block => block.kind === 'file').length - files.length;

  const note = outline.check && 'note' in outline.check ? outline.check.note : '';

  return (
    <Section title="Clean up layout">
      <Hint>
        Lays the text out again with these margins and sizes: every textbox full width, in the size of its level,
        long paragraphs cut to fit. Handwriting stays where it is. Plan it first; the button below applies it.
      </Hint>
      {files.length > 0 ? (
        <TextChoices
          size="small"
          choices={[
            {key: 'note', label: 'Whole note'},
            {key: 'file', label: 'One file'},
          ]}
          value={scope}
          onChange={setScope}
        />
      ) : null}
      {scope === 'file' && file ? (
        <Row>
          <TextLink label="‹" accessibilityLabel="Previous file" disabled={fileIndex === 0} onPress={() => setFileIndex(fileIndex - 1)} />
          <Text style={styles.file} numberOfLines={1}>
            {GLYPH.file} {file.firstLine}
          </Text>
          <TextLink
            label={GLYPH.next}
            accessibilityLabel="Next file"
            disabled={fileIndex >= files.length - 1}
            onPress={() => setFileIndex(fileIndex + 1)}
          />
        </Row>
      ) : null}
      {scope === 'file' && sharing > 0 ? (
        <Hint>Files that share their first page with the file before are cleaned up with the whole note.</Hint>
      ) : null}
      <Checkbox
        label="Put the NOTE titles right on every page"
        checked={allTitles}
        onChange={on => {
          updateSettings(current => ({...current, outline: {...current.outline, cleanupTitles: on}}));
          setAllTitles(on);
        }}
      />
      <Hint>Off: only the pages laid out again get their titles.</Hint>
      {planned ? (
        <>
          <Text style={styles.state}>
            {outline.checking || !outline.check
              ? 'Clean up planned: checking the pages…'
              : outline.check.blockers.length > 0
              ? `Clean up planned, but page ${outline.check.blockers[0].page + 1} ${outline.check.blockers[0].reason}.`
              : `Clean up planned: ${plural(outline.check.pages.length, 'page')} will be laid out again. ${note ? `${note}. ` : ''}Apply clean up below does it.`}
          </Text>
          <Row>
            <TextLink label="Cancel clean up" onPress={() => outline.undo(CLEANUP_KEY)} disabled={outline.busy} />
          </Row>
        </>
      ) : null}
      <Row>
        <PillButton
          size="small"
          label={loading || !blocks ? 'Reading the outline…' : 'Plan clean up'}
          disabled={loading || !blocks || outline.busy || (scope === 'file' && !file)}
          onPress={() => {
            outline.cleanUp(
              scope === 'file' && file?.fileSource ? {kind: 'file', sourceId: file.fileSource} : {kind: 'note'},
            );
          }}
        />
      </Row>
    </Section>
  );
}

const styles = StyleSheet.create({
  state: {
    fontSize: FONT.medium,
    color: COLORS.text,
  },
  file: {
    flexShrink: 1,
    fontSize: FONT.medium,
    color: COLORS.text,
  },
});
