/**
 * Settings → About (technical-design-about-tab.md §3, layout after Kept GTD's About tab): left the
 * name with the version, the slogan, build, commit, device and the project's address, and how to
 * report problems and ideas; right "What's new" from the CHANGELOG bundled into the build
 * (generated/changelog.ts), one choice per version, paged instead of scrolled. Older versions are
 * in CHANGELOG.md on GitHub.
 */
import React, {useMemo, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {reportDevice} from '../../../actions/problemReport';
import {
  buildLine,
  buildVersionText,
  changelogSegments,
  commitLine,
  deviceLine,
  releaseHeader,
  releaseTabLabel,
} from '../../../domain/aboutText';
import {BUILD_INFO} from '../../../generated/buildInfo';
import {CHANGELOG, CHANGELOG_TOTAL} from '../../../generated/changelog';
import PagedText from '../../../ui/PagedText';
import TextChoices from '../../../ui/TextChoices';
import {COLORS, FONT, SPACING} from '../../../ui/theme';
import {Hint, Section} from './SettingsParts';

const PROJECT_URL = 'github.com/tilmanbergt/manuscript';
const SLOGAN = 'Edit like it’s paper. Keep it as text.';
const FORMERLY = 'Formerly Textbox Tools';

export default function AboutSettings(): React.JSX.Element {
  const device = useMemo(() => deviceLine(reportDevice()), []);
  return (
    <View style={styles.row}>
      <View style={styles.left}>
        <View style={styles.lines}>
          <Text style={styles.title}>Manuscript {buildVersionText(BUILD_INFO)}</Text>
          <Text style={styles.slogan}>{SLOGAN}</Text>
          <Hint>{FORMERLY}</Hint>
          <Hint>{buildLine(BUILD_INFO)}</Hint>
          <Hint>{commitLine(BUILD_INFO)}</Hint>
          {device ? <Hint>{device}</Hint> : null}
          <Hint>sn-plugin-lib {BUILD_INFO.snPluginLib}</Hint>
          <Hint>{PROJECT_URL}</Hint>
        </View>
        <Section title="Problems and ideas">
          <Hint>
            Reports are very welcome: they are how Manuscript gets better. Open an issue at {PROJECT_URL}: a bug, an idea, a
            question. For a bug, Settings → Diagnostics → Write Diagnostic Data saves a file to attach.
          </Hint>
        </Section>
      </View>
      <View style={styles.divider} />
      <View style={styles.right}>
        <WhatsNew />
      </View>
    </View>
  );
}

function WhatsNew(): React.JSX.Element {
  const [selected, setSelected] = useState(0);
  const release = CHANGELOG[Math.min(selected, CHANGELOG.length - 1)];
  const segments = useMemo(() => (release ? changelogSegments(release.markdown) : []), [release]);
  return (
    <Section title="What’s new" fill>
      {release ? (
        <>
          {CHANGELOG.length > 1 ? (
            <TextChoices
              accessibilityLabel="Version"
              size="small"
              choices={CHANGELOG.map((r, index) => ({key: index, label: releaseTabLabel(r, BUILD_INFO.nextVersion)}))}
              value={selected}
              onChange={setSelected}
            />
          ) : null}
          <View style={styles.notes}>
            <PagedText
              segments={segments.length > 0 ? segments : [{text: 'No notes for this version.', style: 'muted'}]}
              header={releaseHeader(release, BUILD_INFO.nextVersion)}
              resetKey={release.version}
            />
          </View>
          {CHANGELOG_TOTAL > CHANGELOG.length ? <Hint>Earlier versions: CHANGELOG.md at {PROJECT_URL}</Hint> : null}
        </>
      ) : (
        <Hint>No release notes in this build.</Hint>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  row: {
    flex: 1,
    flexDirection: 'row',
  },
  left: {
    width: '42%',
    gap: SPACING.xl,
  },
  lines: {
    gap: 2,
  },
  title: {
    fontSize: FONT.large,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: SPACING.xs,
  },
  slogan: {
    fontSize: FONT.medium,
    color: COLORS.text,
    marginBottom: SPACING.xs,
  },
  divider: {
    width: 1,
    backgroundColor: COLORS.border,
    marginHorizontal: SPACING.lg,
  },
  right: {
    flex: 1,
  },
  notes: {
    flex: 1,
  },
});
