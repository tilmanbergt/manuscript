/**
 * Shown when a file permission was not granted: every other screen reads or writes the note, so
 * nothing can open without it. Ask again brings the Supernote's dialog back; once both permissions
 * are granted, `onGranted` goes on to the screen the button was for.
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import ScreenFrame from '../ui/ScreenFrame';
import {COLORS, FONT, SPACING} from '../ui/theme';
import {useBusyAction} from '../ui/useBusyAction';

const STILL_MISSING = 'File access is still not allowed. Tap Ask again and allow both reading and writing.';

interface Props {
  /** Asks for the missing permissions; true when all are granted. */
  onAsk: () => Promise<boolean>;
  onGranted: () => void;
  onClose: () => void;
}

export default function PermissionScreen({onAsk, onGranted, onClose}: Props): React.JSX.Element {
  const {busy, progress, status, setStatus, run} = useBusyAction();
  const askAgain = () =>
    run('Waiting for your answer…', onAsk, {
      fallback: STILL_MISSING,
      log: ['Permissions', 'ask again failed'],
      onDone: granted => (granted ? onGranted() : setStatus({kind: 'error', text: STILL_MISSING})),
    });
  return (
    <ScreenFrame
      title="Manuscript"
      onClose={onClose}
      status={status}
      progress={progress}
      primary={{label: 'Ask again', busy, busyLabel: 'Asking…', onPress: askAgain}}>
      <View style={styles.body}>
        <Text style={styles.lead}>Manuscript needs access to your files.</Text>
        <Text style={styles.text}>
          It reads and changes the textboxes of your notes and imports text files. Without permission to read and write
          files it can't open.
        </Text>
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    padding: SPACING.xl,
    gap: SPACING.md,
  },
  lead: {
    fontSize: FONT.large,
    fontWeight: '700',
    color: COLORS.text,
  },
  text: {
    fontSize: FONT.medium,
    color: COLORS.text,
  },
});
