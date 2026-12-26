/**
 * A heading's or paragraph's thinking pages in its panel (technical-design-thinking-pages.md §3,
 * boards 3 and 4): the open ones it is linked on, a new one, a link on an open one. "Move to a
 * thinking page ›" takes a paragraph out of the text and is asked for by the panel.
 */
import React, {useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import type {OutlineBlock} from '../../../../domain/outlineModel';
import type {ThinkingPage} from '../../../../domain/thinkingPages';
import AskInPlace from '../../../../ui/AskInPlace';
import PagedSection from '../../../../ui/PagedSection';
import TextLink from '../../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../../ui/theme';
import type {Thinking} from '../../thinking/useThinking';
import {partStyles} from './changeParts';

const ROW_HEIGHT = 40;
const ROWS = 3;

interface Props {
  thinking: Thinking;
  block: OutlineBlock;
  disabled: boolean;
  /** Asks where the paragraph should go; null for a heading. */
  onMove: (() => void) | null;
}

export default function ThinkingLinks({thinking, block, disabled, onMove}: Props): React.JSX.Element {
  const [step, setStep] = useState<'new' | 'link' | null>(null);
  const about = thinking.about(block);
  const others = thinking.open.filter(page => !about.includes(page));
  const busy = disabled || thinking.busy;
  if (step === 'new') {
    return (
      <AskInPlace
        title={`${thinking.newPageAbout(block).name}: a new page at the end of the note, with a link to this ${block.kind}.`}
        yes="Make the page"
        busy={busy}
        onYes={() => {
          setStep(null);
          thinking.make(block);
        }}
        onCancel={() => setStep(null)}
      />
    );
  }
  const list = step === 'link' ? others : about;
  return (
    <View style={styles.list}>
      {list.length > 0 ? (
        <PagedSection<ThinkingPage>
          header={step === 'link' ? 'Link to' : 'Thinking pages'}
          rows={list}
          rowHeight={() => ROW_HEIGHT}
          viewportHeight={Math.min(ROWS, list.length) * ROW_HEIGHT}
          resetKey={step ?? 'about'}
          renderRow={page => (
            <View key={page.number} style={styles.row}>
              {step === 'link' ? (
                <TextLink
                  label={page.name}
                  accessibilityLabel={`Link to ${page.name}`}
                  onPress={() => {
                    setStep(null);
                    thinking.link(block, page);
                  }}
                  disabled={busy}
                />
              ) : (
                <>
                  <Text style={styles.name} numberOfLines={1}>
                    {page.name}
                  </Text>
                  <TextLink label="Go to the page ›" accessibilityLabel={`Go to ${page.name}`} onPress={() => thinking.goTo(page)} disabled={busy} />
                </>
              )}
            </View>
          )}
        />
      ) : (
        <Text style={partStyles.hint}>Thinking pages</Text>
      )}
      <View style={partStyles.links}>
        {step === 'link' ? (
          <TextLink label="Cancel" onPress={() => setStep(null)} />
        ) : (
          <>
            <TextLink label="New thinking page" onPress={() => setStep('new')} disabled={busy} />
            {others.length > 0 ? <TextLink label="Link to a thinking page…" onPress={() => setStep('link')} disabled={busy} /> : null}
            {onMove ? <TextLink label="Move to a thinking page ›" onPress={onMove} disabled={busy} /> : null}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: SPACING.xs,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: ROW_HEIGHT,
    gap: SPACING.sm,
  },
  name: {
    flex: 1,
    fontSize: FONT.small,
    color: COLORS.text,
  },
});
