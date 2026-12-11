/**
 * The panel for a change (technical-design-page-workspace.md §1, canvas C2–C12): at the top the
 * signs of the changes on the same line as switches (only when there are several), then the
 * change's name with its circle from the page, and for a replacement what it does ("n" → "ne",
 * technical-design-replace-panel.md). Tagged text shows its handwriting and "Read as"; a mark only what it does. The
 * page shows the result, so there is no "reads" line. A change whose place is unsure says why and
 * offers "Looks right" (technical-design-page-parts-to-decide.md §3.6). Fine tuning - the place, start and end, a
 * swap's parts, capitals, punctuation to remove as well - is behind "Adjust…": its ‹ › change the
 * page at once, Apply keeps them, Cancel takes them back. "Drop…" asks right here.
 */
import React, {useEffect, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {ReviewChange} from '../../../../domain/markerTypes';
import {changeLine, changeTitle} from '../../../../domain/marks/kinds';
import {mayBePunctuation} from '../../../../domain/punctText';
import type {MarginSign} from '../../../../domain/pageView/marginSigns';
import type {PunctuationChar} from '../../../../domain/marks/shapes/punct';
import Checkbox from '../../../../ui/Checkbox';
import MarkSign from '../../../../ui/MarkSign';
import TextLink from '../../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../../ui/theme';
import {EdgeControl, PenText, QuickPicks, partStyles, type PenDetail} from './changeParts';

interface Props {
  change: ReviewChange;
  /** The changes on the same line with their signs, this one among them (switches when several). */
  siblings: Array<{opId: string; sign: MarginSign}>;
  onSwitch: (opId: string) => void;
  pen: PenDetail | null;
  editing: boolean;
  onEditing: (editing: boolean) => void;
  /** Adjust… is open: the page turns and Apply wait. */
  onAdjusting: (adjusting: boolean) => void;
  busy: boolean;
  onSaveText: (text: string | null) => void;
  onRecognizeAgain: () => void;
  onNudge: (edge: number, delta: number) => void;
  onFixCase: (fixCase: boolean) => void;
  onRemovePunct: (removePunct: boolean) => void;
  onPunctChar: (char: PunctuationChar) => void;
  /** "Looks right" on an unsure place; null when the place is sure or already said to look right. */
  onLooksRight: (() => void) | null;
  /** Null when the change can't be dropped. */
  onDrop: (() => void) | null;
  /** Drop's question, shown in place of the links while it is asked. */
  dropConfirm: React.ReactNode;
}

export default function ChangePanel({
  change,
  siblings,
  onSwitch,
  pen,
  editing,
  onEditing,
  onAdjusting,
  busy,
  onSaveText,
  onRecognizeAgain,
  onNudge,
  onFixCase,
  onRemovePunct,
  onPunctChar,
  onLooksRight,
  onDrop,
  dropConfirm,
}: Props): React.JSX.Element {
  const [adjusting, setAdjusting] = useState(false);
  // What Adjust… changed, to take back on Cancel.
  const nudges = useRef<Array<[number, number]>>([]);
  const options = useRef<{fixCase?: boolean; removePunct?: boolean}>({});
  useEffect(() => {
    setAdjusting(false);
    nudges.current = [];
  }, [change.id]);
  useEffect(() => onAdjusting(adjusting), [adjusting, onAdjusting]);
  // A panel that goes (another subject, the page redrawn) leaves nothing waiting on it.
  useEffect(() => () => onAdjusting(false), [onAdjusting]);

  const removable = change.join?.hyphen
    ? {text: change.join.hyphen, checked: change.join.removeHyphen, label: `Also remove "${change.join.hyphen}" (no space between)`}
    : change.closeUp?.punct.text
    ? {text: change.closeUp.punct.text, checked: change.closeUp.removePunct, label: `Also remove "${change.closeUp.punct.text}"`}
    : null;
  const caps = change.swap?.capsAvailable && !change.swap.waitingFor?.length ? change.swap : null;
  const canAdjust = !!change.edgeView || !!caps || !!removable;
  const title = changeTitle(change);
  const line = changeLine(change);

  const startAdjust = () => {
    nudges.current = [];
    options.current = {fixCase: caps?.fixCase, removePunct: removable?.checked};
    onEditing(false);
    setAdjusting(true);
  };
  const cancelAdjust = () => {
    [...nudges.current].reverse().forEach(([edge, delta]) => onNudge(edge, -delta));
    nudges.current = [];
    if (caps && options.current.fixCase !== undefined && caps.fixCase !== options.current.fixCase) {
      onFixCase(options.current.fixCase);
    }
    if (removable && options.current.removePunct !== undefined && removable.checked !== options.current.removePunct) {
      onRemovePunct(options.current.removePunct);
    }
    setAdjusting(false);
  };

  return (
    <View style={styles.panel}>
      {siblings.length > 1 ? (
        <View style={styles.switches}>
          {siblings.map(item => (
            <Pressable
              key={item.opId}
              accessibilityRole="button"
              accessibilityState={{selected: item.opId === change.id}}
              accessibilityLabel={item.sign.type === 'number' ? `Change ${item.sign.label}` : 'Change on this line'}
              disabled={busy || adjusting || editing || item.opId === change.id}
              onPress={() => onSwitch(item.opId)}
              style={styles.switch}>
              <MarkSign sign={item.sign} size={22} filled={item.opId === change.id} />
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={styles.titleRow}>
        {title.sign ? <MarkSign sign={title.sign} size={26} filled={false} /> : null}
        <Text style={styles.title}>{title.name}</Text>
      </View>
      {line ? <Text style={partStyles.text}>{line}</Text> : null}
      {adjusting ? (
        <View style={styles.adjust}>
          {change.edgeView ? (
            <EdgeControl
              view={change.edgeView}
              disabled={busy}
              onNudge={(edge, delta) => {
                nudges.current.push([edge, delta]);
                onNudge(edge, delta);
              }}
            />
          ) : null}
          {caps ? <Checkbox label="Fix capitals (the new first word starts the sentence)" checked={caps.fixCase} onChange={onFixCase} disabled={busy} /> : null}
          {removable ? <Checkbox label={removable.label} checked={removable.checked} onChange={onRemovePunct} disabled={busy} /> : null}
          <View style={partStyles.links}>
            <TextLink label="Apply" onPress={() => setAdjusting(false)} disabled={busy} />
            <TextLink label="Cancel" onPress={cancelAdjust} disabled={busy} />
          </View>
        </View>
      ) : (
        <>
          {pen ? (
            <PenText pen={pen} editing={editing} onEditing={onEditing} busy={busy} onSaveText={onSaveText} onRecognizeAgain={onRecognizeAgain} />
          ) : null}
          {change.uncertain && onLooksRight ? <Text style={partStyles.text}>Check the place: {change.uncertain}</Text> : null}
          {change.insideSwap ? <Text style={partStyles.hint}>Inside a swap: made first, then the parts change places.</Text> : null}
          {change.swap?.waitingFor?.length ? (
            <Text style={partStyles.hint}>Waits for the change inside it: once that text is read, the parts swap with it.</Text>
          ) : null}
          {change.punct ? (
            <QuickPicks chosen={change.punct.char} disabled={busy} onPick={onPunctChar} />
          ) : pen && !editing && mayBePunctuation(pen.text) ? (
            // Text that may be punctuation misread: one tap sets it (fine-marks §9.7, replace-panel §3).
            <QuickPicks chosen={null} disabled={busy} onPick={onSaveText} />
          ) : null}
          {editing
            ? null
            : dropConfirm ?? (
                <View style={partStyles.links}>
                  {change.uncertain && onLooksRight ? <TextLink label="Looks right" onPress={onLooksRight} disabled={busy} /> : null}
                  {canAdjust ? <TextLink label="Adjust…" onPress={startAdjust} disabled={busy} /> : null}
                  {onDrop ? <TextLink label="Drop…" onPress={onDrop} disabled={busy} /> : null}
                </View>
              )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: SPACING.sm,
  },
  switches: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  switch: {
    minWidth: 40,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  title: {
    fontSize: FONT.medium,
    fontWeight: '600',
    color: COLORS.text,
  },
  adjust: {
    gap: SPACING.sm,
  },
});
