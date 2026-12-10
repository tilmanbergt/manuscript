/**
 * The panel for a change (technical-design-page-workspace.md §1, canvas C2–C12): at the top the
 * signs of the changes on the same line as switches (only when there are several), then the
 * change's name. Tagged text shows its handwriting and "Read as"; a mark only what it does. The
 * page shows the result, so there is no "reads" line. Fine tuning - the place, start and end, a
 * swap's parts, capitals, punctuation to remove as well - is behind "Adjust…": its ‹ › change the
 * page at once, Apply keeps them, Cancel takes them back. "Drop…" asks right here.
 */
import React, {useEffect, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {RecognizedEditOperation} from '../../../../domain/markerTypes';
import {changeLabel} from '../../../../domain/marks/markNames';
import type {MarginSign} from '../../../../domain/pageView/marginSigns';
import type {PunctuationChar} from '../../../../domain/marks/shapes/punct';
import Checkbox from '../../../../ui/Checkbox';
import MarkSign from '../../../../ui/MarkSign';
import TextLink from '../../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../../ui/theme';
import {EdgeControl, PenText, QuickPicks, partStyles, type PenDetail} from './changeParts';

interface Props {
  operation: RecognizedEditOperation;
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
  /** Null when the change can't be dropped. */
  onDrop: (() => void) | null;
  /** Drop's question, shown in place of the links while it is asked. */
  dropConfirm: React.ReactNode;
}

export default function ChangePanel({
  operation,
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
  }, [operation.id]);
  useEffect(() => onAdjusting(adjusting), [adjusting, onAdjusting]);
  // A panel that goes (another subject, the page redrawn) leaves nothing waiting on it.
  useEffect(() => () => onAdjusting(false), [onAdjusting]);

  const removable = operation.join?.hyphen
    ? {text: operation.join.hyphen, checked: operation.join.removeHyphen, label: `Also remove "${operation.join.hyphen}" (no space between)`}
    : operation.closeUp?.punct.text
    ? {text: operation.closeUp.punct.text, checked: operation.closeUp.removePunct, label: `Also remove "${operation.closeUp.punct.text}"`}
    : null;
  const caps = operation.swap?.capsAvailable && !operation.swap.waitingFor?.length ? operation.swap : null;
  const canAdjust = !!operation.edgeView || !!caps || !!removable;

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
              accessibilityState={{selected: item.opId === operation.id}}
              accessibilityLabel={item.sign.type === 'number' ? `Change ${item.sign.label}` : 'Change on this line'}
              disabled={busy || adjusting || editing || item.opId === operation.id}
              onPress={() => onSwitch(item.opId)}
              style={styles.switch}>
              <MarkSign sign={item.sign} size={22} filled={item.opId === operation.id} />
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text style={styles.title}>{changeLabel(operation)}</Text>
      {adjusting ? (
        <View style={styles.adjust}>
          {operation.edgeView ? (
            <EdgeControl
              view={operation.edgeView}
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
          {operation.uncertain ? <Text style={partStyles.text}>Check the place: {operation.uncertain}</Text> : null}
          {operation.insideSwap ? <Text style={partStyles.hint}>Inside a swap: made first, then the parts change places.</Text> : null}
          {operation.swap?.waitingFor?.length ? (
            <Text style={partStyles.hint}>Waits for the change inside it: once that text is read, the parts swap with it.</Text>
          ) : null}
          {operation.punct ? (
            <QuickPicks chosen={operation.punct.char} disabled={busy} onPick={onPunctChar} />
          ) : pen && !editing && pen.text.trim().length > 0 && pen.text.trim().length <= 2 ? (
            // Short recognized text is often punctuation misread: one tap sets it (fine-marks §9.7).
            <QuickPicks chosen={null} disabled={busy} onPick={onSaveText} />
          ) : null}
          {editing
            ? null
            : dropConfirm ?? (
                <View style={partStyles.links}>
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
  title: {
    fontSize: FONT.medium,
    fontWeight: '600',
    color: COLORS.text,
  },
  adjust: {
    gap: SPACING.sm,
  },
});
