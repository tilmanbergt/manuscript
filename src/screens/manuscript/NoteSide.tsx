/**
 * The side of a comment or an image in the Notes tab (technical-design-comments-images.md §5.2;
 * canvas artboards 8 and 9). Every action writes at once; nothing waits for Apply.
 *
 * - Comment: its handwriting large; "Read as" with Read (recognized only when asked), corrected by a tap on it;
 *   Belongs to: the page map with the note and its paragraph framed, the paragraph's first words,
 *   ‹ Paragraph above · Paragraph below ›; Done ✓ (toggles; the row greys) · Use as text › (back
 *   to "?") · Move to a thinking page › (once it is read; asks where, in place of the paragraph and
 *   the buttons) · Drop (the sign goes, the handwriting stays).
 * - Image: its picture; Belongs to with ‹ ›; Place: Before ¶ n · After ¶ n; "Written to the file
 *   in a later version"; Update image (the picture from its strokes as they are now) · Drop.
 */
import React, {useEffect, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import type {NoteEntry} from '../../domain/manuscriptPages';
import type {PenTextState} from '../../domain/markerTypes';
import {noteRowTitle, paragraphLabel} from '../../domain/notes/noteRows';
import type {Rect} from '../../domain/textboxModel';
import AskInPlace from '../../ui/AskInPlace';
import EditableText from '../../ui/EditableText';
import PageMap from '../../ui/PageMap';
import PillButton from '../../ui/PillButton';
import TextLink from '../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../ui/theme';
import {Handwriting} from './review/panel/Handwriting';

interface Props {
  entry: NoteEntry;
  /** The textboxes of the note's page, for the page map. */
  pageRects: Rect[];
  /** Its recognized text, for a comment. */
  penState: PenTextState | null;
  busy: boolean;
  editing: boolean;
  onEditing: (editing: boolean) => void;
  onRead: () => void;
  onSaveText: (text: string | null) => void;
  onStep: (direction: 'above' | 'below') => void;
  onDone: (done: boolean) => void;
  onPlace: (place: 'before' | 'after') => void;
  onUseAsText: () => void;
  onUpdateImage: () => void;
  onDrop: () => void;
  /** The choice of a thinking page for its text (`text`, as read or corrected). */
  renderMove: (text: string, onCancel: () => void) => React.ReactNode;
}

export default function NoteSide({
  entry,
  pageRects,
  penState,
  busy,
  editing,
  onEditing,
  onRead,
  onSaveText,
  onStep,
  onDone,
  onPlace,
  onUseAsText,
  onUpdateImage,
  onDrop,
  renderMove,
}: Props): React.JSX.Element {
  const {row} = entry;
  const comment = row.kind === 'comment';
  const [asking, setAsking] = useState(false);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    setAsking(false);
    setMoving(false);
  }, [entry.key]);
  const text = penState?.status === 'done' ? (penState.correctedText ?? penState.text).trim() : '';
  const gone = 'gone' in row.paragraph && row.paragraph.gone;

  return (
    <View style={styles.side}>
      <View>
        <Text style={styles.title}>{noteRowTitle(row)}</Text>
        <Text style={styles.meta}>{`Page ${entry.page + 1}${comment && row.note.done ? ' · done' : ''}`}</Text>
      </View>
      <Handwriting key={`${row.id}:${row.pictureUri ?? 'strokes'}`} view={{id: row.id, kind: row.kind, number: null, pictureUri: row.pictureUri}} editing={comment && editing} />
      {comment ? (
        <ReadAs penState={penState} busy={busy} editing={editing} onEditing={onEditing} onRead={onRead} onSaveText={onSaveText} />
      ) : null}
      {moving && text ? renderMove(text, () => setMoving(false)) : null}
      {moving && text ? null : (
      <View>
        <Text style={styles.label}>Belongs to</Text>
        <View style={styles.mapRow}>
          <PageMap rects={pageRects} frame={row.rect} second={row.at && row.at.page === entry.page ? row.at.rect : null} width={90} height={120} />
          <View style={styles.belongs}>
            <Text style={styles.words} numberOfLines={3}>
              {row.at ? `${paragraphLabel(row)}: "${row.at.words}"` : 'No paragraph on this page.'}
            </Text>
            {gone ? <Text style={styles.hint}>Your paragraph is gone: nearest one shown.</Text> : null}
            <View style={styles.buttons}>
              <PillButton size="small" label="‹ Paragraph above" onPress={() => onStep('above')} disabled={busy} />
              <PillButton size="small" label="Paragraph below ›" onPress={() => onStep('below')} disabled={busy} />
            </View>
          </View>
        </View>
      </View>
      )}
      {!comment && row.at ? (
        <View>
          <Text style={styles.label}>Place</Text>
          <View style={styles.buttons}>
            <PillButton size="small" label={`Before ¶ ${row.at.number}`} primary={row.note.place === 'before'} onPress={() => onPlace('before')} disabled={busy} />
            <PillButton size="small" label={`After ¶ ${row.at.number}`} primary={row.note.place !== 'before'} onPress={() => onPlace('after')} disabled={busy} />
          </View>
          <Text style={styles.hint}>Written to the file in a later version.</Text>
        </View>
      ) : null}
      {moving && text ? null : asking ? (
        <NoteDropConfirm
          kind={row.kind}
          busy={busy}
          onDrop={() => {
            setAsking(false);
            onDrop();
          }}
          onCancel={() => setAsking(false)}
        />
      ) : (
        <View style={styles.buttons}>
          {comment ? (
            <>
              <PillButton size="small" primary label={row.note.done ? 'Done ✓' : 'Done'} onPress={() => onDone(!row.note.done)} disabled={busy} />
              <PillButton size="small" label="Use as text ›" onPress={onUseAsText} disabled={busy} />
              <PillButton size="small" label="Move to a thinking page ›" onPress={() => setMoving(true)} disabled={busy || editing || !text} />
            </>
          ) : (
            <PillButton size="small" label="Update image" onPress={onUpdateImage} disabled={busy} />
          )}
          <PillButton size="small" label="Drop" onPress={() => setAsking(true)} disabled={busy} />
        </View>
      )}
    </View>
  );
}

/** Drop's question for a comment or image: its sign goes, its handwriting stays (§5.4). */
export function NoteDropConfirm({kind, busy, onDrop, onCancel}: {kind: 'comment' | 'image'; busy: boolean; onDrop: () => void; onCancel: () => void}): React.JSX.Element {
  return <AskInPlace title={`Drop ${kind}? The handwriting stays.`} yes="Drop" busy={busy} onYes={onDrop} onCancel={onCancel} />;
}

/** "Read as …": a comment is recognized only when asked (Read); its text can be corrected. */
function ReadAs({
  penState,
  busy,
  editing,
  onEditing,
  onRead,
  onSaveText,
}: {
  penState: PenTextState | null;
  busy: boolean;
  editing: boolean;
  onEditing: (editing: boolean) => void;
  onRead: () => void;
  onSaveText: (text: string | null) => void;
}): React.JSX.Element {
  const text = penState ? (penState.correctedText ?? penState.text).trim() : '';
  const reading = penState?.status === 'recognizing';
  return (
    <View>
      <Text style={styles.label}>Read as</Text>
      <EditableText
        text={text}
        placeholder={reading ? 'Reading…' : 'Not read yet.'}
        name="the comment"
        editing={editing}
        onEditing={onEditing}
        onDone={onSaveText}
        disabled={busy || reading}>
        <TextLink label={text ? 'Read again' : 'Read'} onPress={onRead} disabled={busy || reading} />
      </EditableText>
    </View>
  );
}

const styles = StyleSheet.create({
  side: {
    flex: 1,
    gap: SPACING.sm,
  },
  title: {
    fontSize: FONT.medium,
    fontWeight: '700',
    color: COLORS.text,
  },
  meta: {
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  label: {
    fontSize: FONT.small - 2,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: COLORS.muted,
  },
  words: {
    fontSize: FONT.medium,
    color: COLORS.text,
  },
  hint: {
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  mapRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.md,
  },
  belongs: {
    flex: 1,
    gap: SPACING.xs,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
});
