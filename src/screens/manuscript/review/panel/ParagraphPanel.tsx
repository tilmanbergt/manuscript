/**
 * A paragraph in the Review's panel (technical-design-page-workspace.md §5, canvas C14): opened by
 * a tap in the left margin beside it. Its kind and page, its text, its status (written at once)
 * and its level; a heading's text is edited right there. A new text or level is planned first and shows what is in the way (edits waiting, a page
 * not read); Apply rebuilds the pages it touches (after a backup if Settings asks), Cancel forgets it. A heading with
 * subheadings asks whether they change along. Below, its thinking pages (`ThinkingLinks`); a paragraph can
 * move to one, asked in place of everything below its text (`MoveToThinkingPage`). A thinking page's
 * own title shows whether it is open or archived.
 */
import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {HEADING_LEVELS, typedHeadingTitle, type HeadingLevel} from '../../../../domain/headingText';
import {BLOCK_STATUSES, STATUS_GLYPH, STATUS_LABEL, type OutlineBlock} from '../../../../domain/outlineModel';
import {canChangeText, editedTitle, sectionOf, type PlannedChange} from '../../../../domain/outlinePlan';
import {plural} from '../../../../domain/plural';
import {strayNote} from '../../../../domain/strayMarks';
import EditableText from '../../../../ui/EditableText';
import TextChoices from '../../../../ui/TextChoices';
import TextLink from '../../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../../ui/theme';
import LevelChoice from '../../outline/LevelChoice';
import type {Outline} from '../../outline/useOutline';
import type {Thinking} from '../../thinking/useThinking';
import {partStyles} from './changeParts';
import MoveToThinkingPage from './MoveToThinkingPage';
import ThinkingLinks from './ThinkingLinks';

const LEVEL_CHOICES = [
  {key: 0, label: '¶', accessibilityLabel: 'Paragraph'},
  ...HEADING_LEVELS.map(level => ({key: level, label: '#'.repeat(level), accessibilityLabel: `Heading level ${level}`})),
];
const STATUS_CHOICES = BLOCK_STATUSES.map(status => ({key: status, label: `${STATUS_GLYPH[status]} ${STATUS_LABEL[status]}`}));

const PAGE_STATES = [
  {key: 'open' as const, label: 'Open'},
  {key: 'final' as const, label: 'Archived'},
];

/** A change planned in this panel for the block. */
const isHere = (change: PlannedChange, key: string | null) =>
  change.key === key && (change.kind === 'level' || change.kind === 'text');

const KIND_LABEL: Record<OutlineBlock['kind'], string> = {
  file: 'File',
  heading: 'Heading',
  paragraph: 'Paragraph',
  aside: 'Set aside',
};

interface Props {
  outline: Outline;
  thinking: Thinking;
  page: number;
  numInPage: number;
  disabled: boolean;
  /** A heading's text is being edited; everything else waits meanwhile. */
  editing: boolean;
  onEditing: (editing: boolean) => void;
  /** Show a page in the Review (a planned change waits for its edits). */
  onReviewPage?: (page: number) => void;
  /** The paragraph went to a thinking page. */
  onMoved: () => void;
  /** The way into the typing screen, for a block that has one. */
  renderTyping?: (block: OutlineBlock) => React.ReactNode;
}

export default function ParagraphPanel({
  outline,
  thinking,
  page,
  numInPage,
  disabled,
  editing,
  onEditing,
  onReviewPage,
  onMoved,
  renderTyping,
}: Props): React.JSX.Element {
  const {blocks, loading, load} = outline;
  useEffect(() => {
    if (!blocks) {
      load();
    }
  }, [blocks, load]);
  const block = blocks?.find(item => item.page === page && item.numInPage === numInPage) ?? null;
  const [ask, setAsk] = useState<0 | HeadingLevel | null>(null);
  const [moving, setMoving] = useState(false);
  // A level or text chosen here but not applied goes with the panel: nothing waits where it can't be seen.
  const blockKey = block?.key ?? null;
  const latest = useRef(outline);
  latest.current = outline;
  useEffect(
    () => () => {
      const now = latest.current;
      const waiting = now.plan.some(change => isHere(change, blockKey));
      if (blockKey && waiting && !now.busy) {
        now.undo(blockKey);
      }
    },
    [blockKey],
  );

  if (!block) {
    return <Text style={partStyles.hint}>{loading || !blocks ? 'Reading the outline…' : 'This paragraph is not in the outline.'}</Text>;
  }
  const busy = disabled || editing || outline.busy;
  const plans = outline.plan.filter(change => isHere(change, block.key));
  const plannedLevel = plans.flatMap(change => (change.kind === 'level' ? [change.level] : []))[0] ?? null;
  const plannedText = plans.flatMap(change => (change.kind === 'text' ? [change.text] : []))[0] ?? null;
  const planned = plans.length > 0;
  const title = editedTitle(block);
  const edits = block.pendingEdits ?? 0;
  const subheadings =
    block.kind === 'heading' && blocks
      ? sectionOf(blocks, block.key).filter(key => key !== block.key && blocks.find(item => item.key === key)?.kind === 'heading').length
      : 0;
  const chooseLevel = (level: 0 | HeadingLevel) => {
    if (level === (block.level ?? 0)) {
      outline.undo(block.key, 'level');
    } else if (subheadings > 0) {
      setAsk(level);
    } else {
      outline.setLevel(block.key, level, false);
    }
  };
  const saveText = (typed: string | null) => {
    const next = typedHeadingTitle(typed ?? '');
    if (next === title) {
      outline.undo(block.key, 'text');
    } else if (next) {
      outline.setText(block.key, next);
    }
  };
  const blockers = planned && outline.check ? outline.check.blockers : [];

  const note = outline.check && 'stray' in outline.check ? strayNote(outline.check.stray) : null;

  // Its place and text stay above the question: what is asked is about them.
  const canMove = block.kind === 'paragraph' && !block.placeholder && edits === 0 && !planned;
  const asking = moving && canMove;
  return (
    <View style={styles.panel}>
      <Text style={partStyles.hint}>
        {`${block.thinking === null ? KIND_LABEL[block.kind] : 'Thinking page'}${block.kind === 'heading' && block.level ? ` ${'#'.repeat(block.level)}` : ''} · page ${block.page + 1}${
          block.pendingEdits === null ? '' : edits > 0 ? ` · ${plural(edits, 'edit')} waiting` : ''
        }`}
      </Text>
      {canChangeText(block) ? (
        <>
          <EditableText
            text={plannedText ?? title}
            name={block.thinking === null ? 'the heading' : 'the title'}
            editing={editing}
            onEditing={onEditing}
            onDone={saveText}
            required
            disabled={busy || edits > 0 || ask !== null}>
            <TextLink label="Edit" onPress={() => onEditing(true)} disabled={busy || edits > 0 || ask !== null} />
          </EditableText>
          {plannedText !== null ? <Text style={partStyles.hint}>{`Was “${title}”`}</Text> : null}
        </>
      ) : (
        <Text style={styles.text} numberOfLines={block.kind === 'paragraph' ? 6 : 3}>
          {block.text}
        </Text>
      )}
      {!asking && !planned && ask === null && !editing ? renderTyping?.(block) : null}
      {asking ? (
        <MoveToThinkingPage
          thinking={thinking}
          source={{kind: 'paragraph', block}}
          place={block}
          from={block.page}
          onMoved={onMoved}
          onCancel={() => setMoving(false)}
        />
      ) : null}
      {block.thinking !== null ? (
        <TextChoices
          caption="Status"
          size="small"
          choices={PAGE_STATES}
          value={block.status === 'final' ? 'final' : 'open'}
          onChange={status => outline.setStatus(block, status)}
          disabled={busy}
        />
      ) : null}
      {!asking && (block.kind === 'heading' || block.kind === 'paragraph') ? (
        <>
          <TextChoices
            caption="Status"
            size="small"
            choices={STATUS_CHOICES}
            value={block.status}
            onChange={status => outline.setStatus(block, status)}
            disabled={busy}
          />
          <TextChoices
            caption="Level"
            size="small"
            choices={LEVEL_CHOICES}
            value={ask ?? plannedLevel ?? block.level ?? 0}
            onChange={level => chooseLevel(level as 0 | HeadingLevel)}
            disabled={busy || edits > 0 || ask !== null}
          />
          {edits > 0 ? (
            <Text style={partStyles.hint}>
              {`Apply or drop this paragraph's edits first to change its ${canChangeText(block) ? 'text or level' : 'level'}.`}
            </Text>
          ) : null}
        </>
      ) : null}
      {ask !== null && blocks ? (
        <>
          <Text style={partStyles.hint}>{`It has ${plural(subheadings, 'subheading')}: how should they change?`}</Text>
          <LevelChoice
            order={blocks}
            plan={outline.plan}
            headingKey={block.key}
            level={ask}
            onChoose={withSubheadings => {
              outline.setLevel(block.key, ask, withSubheadings);
              setAsk(null);
            }}
          />
          <View style={partStyles.links}>
            <TextLink label="Cancel" onPress={() => setAsk(null)} />
          </View>
        </>
      ) : null}
      {planned ? (
        <View style={styles.plan}>
          <Text style={partStyles.text}>
            {outline.checking || !outline.check
              ? 'Checking the pages…'
              : blockers.length > 0
              ? `Not yet: page ${blockers[0].page + 1} ${blockers[0].reason}. Make the change again after that.`
              : `Apply rebuilds ${plural(outline.check.pages.length, 'page')}.${note ? ` ${note}.` : ''}`}
          </Text>
          <View style={partStyles.links}>
            <TextLink
              label="Apply"
              onPress={outline.apply}
              disabled={busy || outline.checking || !outline.check || blockers.length > 0}
            />
            <TextLink label="Cancel" onPress={() => outline.undo(block.key)} disabled={busy} />
            {blockers.length > 0 && onReviewPage && (blockers[0].kind === 'edits' || blockers[0].kind === 'unread') ? (
              <TextLink label={`Review page ${blockers[0].page + 1} ›`} onPress={() => onReviewPage(blockers[0].page)} disabled={busy} />
            ) : null}
          </View>
        </View>
      ) : null}
      {!asking && !planned && ask === null && !block.aside && (block.kind === 'heading' || block.kind === 'paragraph') ? (
        <ThinkingLinks thinking={thinking} block={block} disabled={busy} onMove={canMove ? () => setMoving(true) : null} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: SPACING.md,
  },
  text: {
    fontSize: FONT.medium,
    color: COLORS.text,
  },
  plan: {
    gap: SPACING.xs,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.sm,
  },
});
