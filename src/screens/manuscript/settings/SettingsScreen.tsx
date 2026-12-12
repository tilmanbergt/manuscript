/**
 * The Manuscript card's Settings tab (technical-design-settings-layout-files.md §3,
 * technical-design-page-workspace.md §5): one sub-tab per area: the structure's headings, the page
 * layout with Clean up layout, the export rules, the calibration of the text measurement,
 * diagnostics and timings, and About with the version and What's new. Shares the card's state, so a calibration change re-reads the page the
 * review shows and a heading setting reads the outline again. The card's button applies a planned
 * clean up.
 */
import React from 'react';
import {StyleSheet, View} from 'react-native';
import CountTabs from '../../../ui/CountTabs';
import {SPACING} from '../../../ui/theme';
import type {LinkedFiles} from '../useLinkedFiles';
import type {ManuscriptReview} from '../useManuscriptReview';
import type {Outline} from '../outline/useOutline';
import AboutSettings from './AboutSettings';
import CalibrationSettings from './CalibrationSettings';
import CleanupSection from './CleanupSection';
import DiagnosticsSettings from './DiagnosticsSettings';
import BackupSettings from './BackupSettings';
import ExportSettings from './ExportSettings';
import LayoutSettings from './LayoutSettings';
import OutlineSettings from './OutlineSettings';

export type SettingsTab = 'outline' | 'layout' | 'export' | 'calibration' | 'diagnostics' | 'about';

interface Props {
  review: ManuscriptReview;
  source: LinkedFiles;
  outline: Outline;
  /** The sub-tab shown, kept by the card (Import's and Export's links open one). */
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
}

export default function SettingsScreen({review, source, outline, tab, onTab}: Props): React.JSX.Element {
  return (
    <View style={styles.screen}>
      <View style={styles.tabs}>
        <CountTabs<SettingsTab>
          tabs={[
            {key: 'outline', label: 'Structure'},
            {key: 'layout', label: 'Layout'},
            {key: 'export', label: 'Export'},
            {key: 'calibration', label: 'Calibration'},
            {key: 'diagnostics', label: 'Diagnostics'},
            {key: 'about', label: 'About'},
          ]}
          activeKey={tab}
          onChange={onTab}
        />
      </View>
      <View style={styles.body}>
        {tab === 'outline' ? <OutlineSettings outline={outline} source={source} /> : null}
        {tab === 'layout' ? (
          <LayoutSettings cleanup={<CleanupSection outline={outline} />} />
        ) : null}
        {tab === 'export' ? (
          <>
            <ExportSettings />
            <BackupSettings />
          </>
        ) : null}
        {tab === 'calibration' ? <CalibrationSettings review={review} /> : null}
        {tab === 'diagnostics' ? <DiagnosticsSettings review={review} /> : null}
        {tab === 'about' ? <AboutSettings /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  tabs: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.sm,
  },
  body: {
    flex: 1,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.base,
    gap: SPACING.xl,
  },
});
