/**
 * The panel for a To decide item (technical-design-page-parts-to-decide.md §3.5), in the change
 * panel's language and in fixed zones: the head (its sign, what it is, why), the picture (the
 * handwriting with "Read as", or the mark's strokes), the question (an unclear mark's readings;
 * where a place goes, with its edges behind "Adjust…"), and the actions as text links at the
 * panel's foot, where they stay whatever the content above them, in groups
 * (`domain/marks/decideActions.ts`, technical-design-review-clarity.md §4). Kinds:
 *
 * - Place open: the new text at the nearest place found, Here · Insert right here · Drop….
 * - Text without a mark: "Put it in the text" Pick a mark on this page › (when the page has one) ·
 *   Insert right here · Draw a mark in the note ›, "Keep it beside the text" Comment · Image, then Drop….
 * - Unclear: the readings pass 1 found; a chosen one shows its place, Here; Ignore · Remove strokes….
 * - A comment or image without a paragraph: ‹ Paragraph above · Paragraph below › · Drop….
 */
import React, {useEffect, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import type {DecideEntry} from '../../../../domain/manuscriptPages';
import {nudgeShift, type EdgeShift} from '../../../../domain/edgeShift';
import {decideView} from '../../../../domain/marks/decide';
import type {PenEditView} from '../../../../domain/markerTypes';
import type {NoteKind} from '../../../../domain/penEditTags';
import {signOfDecide} from '../../../../domain/pageView/pageDecide';
import MarkSign from '../../../../ui/MarkSign';
import StrokeDrawing from '../../../../ui/StrokeDrawing';
import TextChoices from '../../../../ui/TextChoices';
import TextLink from '../../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../../ui/theme';
import {EdgeControl, PenText, partStyles, type PenDetail} from './changeParts';
import {DECIDE_ACTION_LABEL, decideActionGroups, type DecideActionId} from '../../../../domain/marks/decideActions';

/** The picture of a mark: one fixed height, so the zones below never move. */
const PICTURE = 110;

interface Props {
  entry: DecideEntry;
  /** The text's view and its text, for place open and text without a mark. */
  pen: PenDetail | null;
  /** The new text a place open puts in (the pen text), for its result line. */
  insert: string;
  busy: boolean;
  editing: boolean;
  onEditing: (editing: boolean) => void;
  onSaveText: (text: string | null) => void;
  /** Read the handwriting again (the typed text stays). */
  onRecognizeAgain: () => void;
  onHere: (edges: EdgeShift | null, option?: number) => void;
  onSelectMark: () => void;
  /** Pick a mark on this page; null when the page has none to offer. */
  onPickMark?: (() => void) | null;
  onPlaceHere: () => void;
  /** Text without a mark kept as a comment or an image. */
  onKeepAs: (kind: NoteKind) => void;
  /** A note without a paragraph: choose the one before or after it on the pages beside it. */
  onStepParagraph: (direction: 'above' | 'below') => void;
  onIgnore: () => void;
  /** Null when there is nothing to drop or remove. */
  onDrop: (() => void) | null;
  /** Drop's question, shown in place of the actions while it is asked. */
  dropConfirm: React.ReactNode;
}

export default function DecidePanel({
  entry,
  pen,
  insert,
  busy,
  editing,
  onEditing,
  onSaveText,
  onRecognizeAgain,
  onHere,
  onSelectMark,
  onPickMark = null,
  onPlaceHere,
  onKeepAs,
  onStepParagraph,
  onIgnore,
  onDrop,
  dropConfirm,
}: Props): React.JSX.Element {
  const {item} = entry;
  const [edges, setEdges] = useState<EdgeShift | null>(null);
  const [option, setOption] = useState<number | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  useEffect(() => {
    setEdges(null);
    setAdjusting(false);
    setOption(item.options && item.options.length === 1 ? 0 : null);
  }, [entry.key, item.options]);

  const nudge = (edge: number, delta: number) => setEdges(current => nudgeShift(current, edge, delta));
  const chosen = option !== null ? item.options?.[option] ?? null : null;
  const place = item.kind === 'unclear' ? chosen?.at ?? null : item.guess;
  const text = item.kind === 'unclear' ? chosen?.text ?? '' : item.text ?? '';
  const view = place && text ? decideView(text, place, edges, item.kind === 'placeOpen' ? insert : '') : null;
  const title =
    item.kind === 'noMark' ? `${item.summary} without a mark` : item.kind === 'noParagraph' ? `${item.summary} without a paragraph` : item.summary;
  const canHere = (item.kind === 'placeOpen' && !!item.guess) || (item.kind === 'unclear' && !!chosen?.change);
  const groups = decideActionGroups({
    kind: item.kind,
    canHere,
    canAdjust: !!view,
    canPlaceHere: item.kind === 'placeOpen' && !!item.canPlaceHere,
    canIgnore: item.kind === 'unclear' && !!item.ignore,
    canDrop: !!onDrop,
    canPick: !!onPickMark,
  });
  const handlers: Record<DecideActionId, () => void> = {
    here: () => (item.kind === 'unclear' ? onHere(edges, option ?? undefined) : onHere(edges)),
    adjust: () => setAdjusting(true),
    insertHere: onPlaceHere,
    selectMark: onSelectMark,
    pickMark: () => onPickMark?.(),
    paragraphAbove: () => onStepParagraph('above'),
    paragraphBelow: () => onStepParagraph('below'),
    comment: () => onKeepAs('comment'),
    image: () => onKeepAs('image'),
    ignore: onIgnore,
    drop: () => onDrop?.(),
    removeStrokes: () => onDrop?.(),
  };

  return (
    <View style={styles.panel}>
      <View style={styles.head}>
        <MarkSign sign={{type: 'number', label: signOfDecide(item)}} size={22} filled />
        <Text style={styles.title}>{title}</Text>
      </View>
      <Text style={partStyles.hint} numberOfLines={3}>
        {item.reason}
      </Text>
      {pen && (item.kind === 'noMark' || item.kind === 'placeOpen') ? (
        <PenText pen={pen} editing={editing} onEditing={onEditing} busy={busy} onSaveText={onSaveText} onRecognizeAgain={onRecognizeAgain} />
      ) : item.strokes.length > 0 ? (
        <StrokeDrawing strokes={item.strokes} style={styles.picture} />
      ) : null}
      {item.kind === 'unclear' && item.words ? <Text style={partStyles.text}>Under it: "{item.words}"</Text> : null}
      {item.kind === 'unclear' && item.options && item.options.length > 0 ? (
        <TextChoices
          caption="Read as"
          choices={item.options.map((choice, index) => ({key: index, label: choice.label}))}
          value={option}
          onChange={index => {
            setOption(index);
            setEdges(null);
          }}
          disabled={busy}
          size="small"
        />
      ) : null}
      {chosen?.reason ? <Text style={partStyles.hint}>{chosen.reason}</Text> : null}
      {view && adjusting ? (
        <View style={styles.adjust}>
          <EdgeControl view={view} disabled={busy} onNudge={nudge} />
          <View style={partStyles.links}>
            <TextLink label="Done" onPress={() => setAdjusting(false)} disabled={busy} />
            <TextLink
              label="Cancel"
              onPress={() => {
                setEdges(null);
                setAdjusting(false);
              }}
              disabled={busy}
            />
          </View>
        </View>
      ) : view?.result ? (
        <Text style={partStyles.text} numberOfLines={3}>
          {view.result}
        </Text>
      ) : null}
      {editing || adjusting ? null : (
        <View style={styles.actions}>
          {dropConfirm ?? (
            <View style={styles.groups}>
              {groups.map(group => (
                <View key={group.actions[0]} style={styles.group}>
                  {group.caption ? <Text style={partStyles.hint}>{group.caption}</Text> : null}
                  <View style={partStyles.links}>
                    {group.actions.map(action => (
                      <TextLink key={action} label={DECIDE_ACTION_LABEL[action]} onPress={handlers[action]} disabled={busy} />
                    ))}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

/** The text's view for the panel's pen text, when the item is a pen edit's. */
export function penOf(views: PenEditView[], id: string | undefined): PenEditView | null {
  return id ? views.find(view => view.id === id) ?? null : null;
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    gap: SPACING.sm,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  title: {
    flex: 1,
    fontSize: FONT.medium,
    fontWeight: '600',
    color: COLORS.text,
  },
  picture: {
    height: PICTURE,
  },
  adjust: {
    gap: SPACING.sm,
  },
  groups: {
    gap: SPACING.sm,
  },
  group: {
    gap: SPACING.xs,
  },
  actions: {
    marginTop: 'auto',
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
});
