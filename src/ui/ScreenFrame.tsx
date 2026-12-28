/**
 * The frame every screen uses (technical-design-calmer-screens.md §3.1, after Kept GTD's
 * WizardFrame): one header line, a body that never scrolls, and a footer.
 *
 * - Header: "‹ Back" (sub-screens), title, short context, the screen's own buttons (Details,
 *   Rules), "?" when the screen has help, Close.
 * - Body: `flex: 1` and bounded, so paged children (PagedSection, PagedText) can measure the room
 *   they have. Help opens as a layer over the body: HelpOverlay for a text, MarkHelp for the
 *   edit-marker help with its pictures.
 * - Footer: the status line left, the one primary button right. A busy primary keeps its place
 *   and shows its busy label, disabled. A small accessory (a checkbox that belongs to the
 *   primary, e.g. Manuscript's "Also update <file>") can sit right before it.
 *
 * - The body sits in an ErrorBoundary: a crash of a screen shows "Something went wrong", Report a
 *   problem and Close instead of an empty card (technical-design-release-readiness.md §4.3).
 *
 * Header and footer have fixed minimum heights, so nothing in the body moves when the status or
 * the button label changes. A change of `screenKey`, the status text or the button label requests an
 * e-ink refresh: progress arrives without a touch, and e-ink doesn't redraw by itself.
 */
import React, {useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import ErrorBoundary from './ErrorBoundary';
import HelpOverlay from './HelpOverlay';
import MarkHelp from './MarkHelp';
import PillButton from './PillButton';
import TextLink from './TextLink';
import {COLORS, FONT, SPACING} from './theme';
import {requestEinkRefresh} from '../utils/screenRefresh';
import {fileNameOf} from '../domain/userMessage';
import {writeProblemReport} from '../actions/problemReport';

export interface FrameButton {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
}

export interface FramePrimary {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  busyLabel?: string;
}

export interface FrameStatus {
  text: string;
  kind?: 'info' | 'error';
  /** What can be done about it, as a link after the text ("Try again"). */
  action?: {label: string; onPress: () => void};
  /** A × after the text puts the message away. */
  onDismiss?: () => void;
}

interface Props {
  title: string;
  context?: string;
  back?: {label: string; onPress: () => void};
  actions?: FrameButton[];
  /**
   * Help behind "?": a text (domain/helpTexts.ts), or the help with Getting started and the marks.
   * `firstStart` opens that help when the screen opens and calls `onFirstStartDone` when it is
   * closed (technical-design-release-readiness.md §5.2); `onCheatSheet` shows the cheat sheet button.
   */
  help?:
    | {title: string; text: string}
    | {title: string; marks: true; firstStart?: boolean; onFirstStartDone?: () => void; onCheatSheet?: () => void};
  onClose?: () => void;
  /** Close waits (a text being typed or a question open that must be finished or cancelled first). */
  closeDisabled?: boolean;
  status?: FrameStatus | null;
  primary?: FramePrimary;
  /** Shown right before the primary button. */
  accessory?: React.ReactNode;
  /** Shown at the footer's start, before the status (the Review's ‹ Page › ‹ Edits ›). */
  footerStart?: React.ReactNode;
  screenKey?: string;
  children: React.ReactNode;
}

export default function ScreenFrame({
  title,
  context,
  back,
  actions,
  help,
  onClose,
  closeDisabled = false,
  status,
  primary,
  accessory,
  footerStart,
  screenKey,
  children,
}: Props): React.JSX.Element {
  const startsWithHelp = !!help && 'marks' in help && !!help.firstStart;
  const [helpOpen, setHelpOpen] = useState(startsWithHelp);
  const [firstStart, setFirstStart] = useState(startsWithHelp);
  const closeHelp = () => {
    setHelpOpen(false);
    if (firstStart) {
      setFirstStart(false);
      if (help && 'marks' in help) {
        help.onFirstStartDone?.();
      }
    }
  };

  // Status and button changes during a long run come without a touch, so they ask for a redraw.
  const primaryLabel = primary ? (primary.busy ? primary.busyLabel ?? primary.label : primary.label) : '';
  useEffect(() => {
    requestEinkRefresh();
  }, [screenKey, helpOpen, status?.text, primaryLabel]);

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        {back && (
          <Pressable accessibilityRole="button" onPress={back.onPress} hitSlop={8} style={styles.back}>
            <Text style={styles.backText}>‹ {back.label}</Text>
          </Pressable>
        )}
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.context} numberOfLines={1}>
          {context ?? ''}
        </Text>
        <View style={styles.headerButtons}>
          {(actions ?? []).map(action => (
            <PillButton
              key={action.label}
              label={action.label}
              accessibilityLabel={action.accessibilityLabel}
              disabled={action.disabled}
              onPress={action.onPress}
            />
          ))}
          {help && <PillButton label="?" accessibilityLabel="Help" onPress={() => setHelpOpen(true)} />}
          {onClose && <PillButton label="Close" onPress={onClose} disabled={closeDisabled} />}
        </View>
      </View>
      <View style={styles.body}>
        <ErrorBoundary onReport={reportCrash} onClose={onClose}>
          {children}
        </ErrorBoundary>
        {help && helpOpen && 'marks' in help && (
          <MarkHelp
            title={help.title}
            onClose={closeHelp}
            firstStart={firstStart}
            onCheatSheet={
              help.onCheatSheet
                ? () => {
                    closeHelp();
                    help.onCheatSheet?.();
                  }
                : undefined
            }
          />
        )}
        {help && helpOpen && 'text' in help && (
          <HelpOverlay title={help.title} text={help.text} onClose={() => setHelpOpen(false)} />
        )}
      </View>
      <View style={styles.footer}>
        {footerStart}
        <Text
          style={[styles.status, status?.kind === 'error' && styles.statusError]}
          numberOfLines={2}
          accessibilityLiveRegion="polite">
          {status?.text ?? ''}
        </Text>
        {status?.action ? <TextLink label={status.action.label} onPress={status.action.onPress} /> : null}
        {status?.onDismiss ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Dismiss the message" onPress={status.onDismiss} style={styles.dismiss}>
            <Text style={styles.dismissText}>×</Text>
          </Pressable>
        ) : null}
        {accessory}
        {primary && (
          <PillButton
            primary
            label={primary.busy ? primary.busyLabel ?? primary.label : primary.label}
            disabled={primary.disabled || primary.busy}
            onPress={primary.onPress}
          />
        )}
      </View>
    </View>
  );
}

async function reportCrash(): Promise<string> {
  return `Saved to EXPORT: ${fileNameOf(await writeProblemReport(false))}`;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
    borderBottomWidth: 2,
    borderBottomColor: COLORS.accent,
  },
  back: {
    marginRight: SPACING.base,
  },
  backText: {
    fontSize: FONT.medium,
    color: COLORS.text,
    textDecorationLine: 'underline',
  },
  title: {
    fontSize: FONT.large,
    fontWeight: '700',
    color: COLORS.text,
    marginRight: SPACING.base,
  },
  context: {
    flex: 1,
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  headerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginLeft: SPACING.sm,
  },
  body: {
    flex: 1,
    overflow: 'hidden',
  },
  footer: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
    borderTopWidth: 2,
    borderTopColor: COLORS.accent,
    gap: SPACING.base,
  },
  status: {
    flex: 1,
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  dismiss: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissText: {
    fontSize: FONT.large,
    color: COLORS.text,
  },
  statusError: {
    color: COLORS.text,
    fontWeight: '700',
  },
});
