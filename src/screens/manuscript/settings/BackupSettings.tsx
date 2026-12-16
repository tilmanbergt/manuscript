/**
 * Settings → Export → Backups (technical-design-optional-backups.md): whether every change to a
 * note writes a backup of the affected text first. Off by default.
 */
import React, {useCallback, useState} from 'react';
import {getSettings, updateSettings} from '../../../storage/settingsFile';
import Checkbox from '../../../ui/Checkbox';
import {Hint, Section} from './SettingsParts';

export default function BackupSettings(): React.JSX.Element {
  const [on, setOn] = useState(() => getSettings().backup.beforeChanges);
  const change = useCallback((next: boolean) => {
    setOn(next);
    updateSettings(current => ({...current, backup: {beforeChanges: next}}));
  }, []);
  return (
    <Section title="Backups">
      <Checkbox label="Create a backup before changes" checked={on} onChange={change} />
      <Hint>Saves the original text in the plugin folder before every change to a note, for recovery by hand.</Hint>
    </Section>
  );
}
