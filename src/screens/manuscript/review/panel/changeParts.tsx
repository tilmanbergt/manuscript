/**
 * Parts of the Review's panels (technical-design-page-workspace.md §4.1), quiet as paper: tagged
 * text read as (an underlined field that grows with the text, under the handwriting), the
 * handwriting itself, one-tap punctuation picks, the edges of a change with ‹ › to move them,
 * and Drop's question asked in place. Controls are text links, not framed buttons.
 */
import React, {useEffect, useState} from 'react';
import {Image, Pressable, StyleSheet, Text, TextInput, View} from 'react-native';
import {loadPenEditStrokePoints} from '../../../../actions/penEditReview';
import type {EdgePoint, EdgeView, PenEditView, PenOperationStatus} from '../../../../domain/markerTypes';
import {PUNCTUATION_CHARS, type PunctuationChar} from '../../../../domain/marks/shapes/punct';
import {penEditNumberText} from '../../../../domain/penEditTags';
import StrokeDrawing from '../../../../ui/StrokeDrawing';
import TextLink from '../../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../../ui/theme';

export type PenDetail = {
  view: PenEditView;
  status: PenOperationStatus;
  /** The text as it stands: the correction, else the recognition. */
  text: string;
};

const STATUS_HINT: Record<PenOperationStatus, string> = {
  recognizing: 'Being read… or tap to write the text',
  ready: '',
  failed: 'Not read: tap to write the text',
  empty: 'Nothing read: tap to write the text',
};

/**
 * Tagged text: its handwriting, then "Read as" with the text underlined; a tap edits it right
 * there (the field grows with the text), Done keeps it, Cancel leaves it. "Read again" asks the
 * recognition once more.
 */
export function PenText({
  pen,
  editing,
  onEditing,
  busy,
  onSaveText,
  onRecognizeAgain,
}: {
  pen: PenDetail;
  editing: boolean;
  onEditing: (editing: boolean) => void;
  busy: boolean;
  onSaveText: (text: string | null) => void;
  onRecognizeAgain?: () => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState(pen.text);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!editing) {
      setDraft(pen.text);
    }
  }, [editing, pen.text]);
  const name = penEditNumberText(pen.view.number);

  return (
    <View style={styles.pen}>
      <Handwriting view={pen.view} />
      <Text style={styles.label}>Read as</Text>
      {editing ? (
        <>
          <TextInput
            style={[styles.field, height > 0 ? {height: Math.max(44, height)} : null]}
            value={draft}
            onChangeText={setDraft}
            onContentSizeChange={event => setHeight(event.nativeEvent.contentSize.height + 8)}
            multiline
            autoFocus
            textAlignVertical="top"
            accessibilityLabel={`Text of ${name}`}
          />
          <View style={styles.links}>
            <TextLink
              label="Done"
              onPress={() => {
                onSaveText(draft.trim() ? draft : null);
                onEditing(false);
              }}
            />
            <TextLink label="Cancel" onPress={() => onEditing(false)} />
          </View>
        </>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Correct the text of ${name}`}
            disabled={busy}
            onPress={() => onEditing(true)}>
            <Text style={[styles.penText, !pen.text ? styles.muted : null]}>{pen.text || STATUS_HINT[pen.status]}</Text>
          </Pressable>
          {onRecognizeAgain ? (
            <View style={styles.links}>
              <TextLink label="Read again" onPress={onRecognizeAgain} disabled={busy || pen.status === 'recognizing'} />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

/** The picture taken when tagging; without one, the handwriting drawn from its stored strokes. */
export function Handwriting({view}: {view: PenEditView}): React.JSX.Element {
  const [strokes, setStrokes] = useState<number[][] | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (view.pictureUri) {
      return;
    }
    loadPenEditStrokePoints(view.id)
      .then(points => alive && setStrokes(points))
      .catch(error => {
        console.warn('[ChangeDetail] strokes not read', String(error));
        if (alive) {
          setStrokes(null);
        }
      });
    return () => {
      alive = false;
    };
  }, [view.id, view.pictureUri]);
  if (view.pictureUri) {
    return <Image source={{uri: view.pictureUri}} style={styles.picture} resizeMode="contain" />;
  }
  if (strokes && strokes.length > 0) {
    return <StrokeDrawing strokes={strokes} style={styles.picture} />;
  }
  return (
    <View style={[styles.picture, styles.noPicture]}>
      <Text style={styles.hint}>{strokes === undefined ? 'Reading…' : 'No picture kept.'}</Text>
    </View>
  );
}

/** One link per punctuation mark: a tap sets it (technical-design-fine-marks.md §9.7). */
export function QuickPicks({
  chosen,
  disabled,
  onPick,
}: {
  chosen: PunctuationChar | null;
  disabled: boolean;
  onPick: (char: PunctuationChar) => void;
}): React.JSX.Element {
  return (
    <View style={styles.links}>
      {PUNCTUATION_CHARS.map(char => (
        <Pressable
          key={char}
          accessibilityRole="button"
          accessibilityLabel={`Use ${char}`}
          accessibilityState={{selected: char === chosen, disabled}}
          disabled={disabled}
          onPress={() => onPick(char)}
          style={styles.pick}>
          <Text style={[styles.pickText, char === chosen ? styles.picked : null]}>{char}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Each edge of the change (Place; Start and End; or a swap's three) with ‹ › to move it. */
export function EdgeControl({
  view,
  disabled,
  onNudge,
}: {
  view: EdgeView;
  disabled: boolean;
  onNudge: (edge: number, delta: number) => void;
}): React.JSX.Element {
  return (
    <View style={styles.edges}>
      {view.edges.map((edge, index) => (
        <EdgeRow key={edge.label} edge={edge} disabled={disabled} onMove={delta => onNudge(index, delta)} />
      ))}
      {view.result ? (
        <Text style={styles.result} numberOfLines={2}>
          {view.result}
        </Text>
      ) : null}
    </View>
  );
}

function EdgeRow({edge, disabled, onMove}: {edge: EdgePoint; disabled: boolean; onMove: (delta: number) => void}): React.JSX.Element {
  return (
    <View style={styles.edgeRow}>
      <Text style={styles.edgeLabel}>{edge.label}</Text>
      <Step label="‹" accessibilityLabel={`${edge.label} one character earlier`} onPress={() => onMove(-1)} disabled={disabled} />
      <View style={styles.edgeText}>
        {/* Cut at the far end if ever too long: the characters next to the bar always show. */}
        <Text style={styles.edgeChars} numberOfLines={1} ellipsizeMode="head">
          {edge.before}
        </Text>
        <View style={styles.bar} />
        <Text style={styles.edgeChars} numberOfLines={1}>
          {edge.after}
        </Text>
      </View>
      <Step label="›" accessibilityLabel={`${edge.label} one character later`} onPress={() => onMove(1)} disabled={disabled} />
    </View>
  );
}

function Step({label, accessibilityLabel, onPress, disabled}: {label: string; accessibilityLabel: string; onPress: () => void; disabled: boolean}): React.JSX.Element {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} disabled={disabled} style={styles.step}>
      <Text style={[styles.stepText, disabled ? styles.muted : null]}>{label}</Text>
    </Pressable>
  );
}

/**
 * Drop, asked in place: a tagged snippet's handwriting can stay or go; a plain mark only goes.
 * The change is not applied either way.
 */
export function DropConfirm({
  title,
  withHandwriting,
  busy,
  onDrop,
  onCancel,
}: {
  title: string;
  withHandwriting: boolean;
  busy: boolean;
  onDrop: (eraseHandwriting: boolean) => void;
  onCancel: () => void;
}): React.JSX.Element {
  return (
    <View style={styles.confirm}>
      <Text style={styles.confirmTitle}>{title}</Text>
      <Text style={styles.hint}>
        {withHandwriting
          ? 'The text stays as it is. Keep: the numbers and the mark go, your writing stays. Erase: the writing goes too (a backup is written first).'
          : 'The text stays as it is; the mark is erased from the page.'}
      </Text>
      <View style={styles.column}>
        {withHandwriting ? (
          <>
            <TextLink label="Drop, keep handwriting" onPress={() => onDrop(false)} disabled={busy} />
            <TextLink label="Drop and erase handwriting" onPress={() => onDrop(true)} disabled={busy} />
          </>
        ) : (
          <TextLink label="Drop and erase the mark" onPress={() => onDrop(false)} disabled={busy} />
        )}
        <TextLink label="Cancel" onPress={onCancel} disabled={busy} />
      </View>
    </View>
  );
}

export const partStyles = StyleSheet.create({
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: SPACING.lg,
  },
  hint: {
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  text: {
    fontSize: FONT.small,
    color: COLORS.text,
  },
});

const styles = StyleSheet.create({
  pen: {
    gap: SPACING.xs,
  },
  picture: {
    alignSelf: 'stretch',
    height: 80,
  },
  noPicture: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  penText: {
    fontSize: FONT.large,
    color: COLORS.text,
    borderBottomWidth: 1.5,
    borderBottomColor: COLORS.text,
    paddingBottom: 2,
  },
  muted: {
    color: COLORS.muted,
  },
  field: {
    minHeight: 44,
    borderBottomWidth: 2,
    borderBottomColor: COLORS.text,
    paddingVertical: SPACING.xs,
    fontSize: FONT.large,
    color: COLORS.text,
  },
  links: partStyles.links,
  column: {
    alignItems: 'flex-start',
  },
  hint: partStyles.hint,
  pick: {
    minWidth: 36,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickText: {
    fontSize: FONT.large,
    color: COLORS.text,
  },
  picked: {
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  edges: {
    gap: SPACING.xs,
  },
  edgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  edgeLabel: {
    width: 56,
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  edgeText: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  edgeChars: {
    fontSize: FONT.medium,
    color: COLORS.text,
    flexShrink: 1,
  },
  bar: {
    width: 2,
    height: 26,
    marginHorizontal: 3,
    backgroundColor: COLORS.text,
  },
  step: {
    minWidth: 40,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: {
    fontSize: FONT.large,
    color: COLORS.text,
  },
  result: {
    fontSize: FONT.small,
    color: COLORS.text,
  },
  confirm: {
    gap: SPACING.xs,
    borderTopWidth: 1,
    borderTopColor: COLORS.text,
    paddingTop: SPACING.sm,
  },
  confirmTitle: {
    fontSize: FONT.medium,
    fontWeight: '700',
    color: COLORS.text,
  },
});
