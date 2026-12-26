/**
 * The Thinking tab (technical-design-thinking-pages.md §3.5, board 7): the note's thinking pages,
 * open ones first, each with its linked sections. A tap on a section shows its page in the Review;
 * "Go to the page ›" closes the card and shows the thinking page in NOTE. The page Manuscript was
 * opened on is framed.
 */
import React, {useEffect} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {linkText} from '../../../domain/thinkingLinks';
import type {ThinkingPage} from '../../../domain/thinkingPages';
import EmptyState from '../../../ui/EmptyState';
import PagedSection from '../../../ui/PagedSection';
import TextChoices from '../../../ui/TextChoices';
import TextLink from '../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../ui/theme';
import type {Outline} from '../outline/useOutline';
import type {Thinking} from './useThinking';

const LINE = 40;
const COLUMNS = 2;
const STATE_CHOICES = [
  {key: 'open' as const, label: 'Open'},
  {key: 'archived' as const, label: 'Archived'},
];

interface Props {
  thinking: Thinking;
  outline: Outline;
  /** The page Manuscript was opened on. */
  openedOn: number | null;
  /** Shows a page in the Review. */
  onReviewPage: (page: number) => void;
}

const sectionLines = (page: ThinkingPage) => Math.max(1, Math.ceil(page.sections.length / COLUMNS));
/** Name, sections, status, and the room around them. */
const rowHeight = (page: ThinkingPage) => (2 + sectionLines(page)) * LINE + 2 * SPACING.sm;

export default function ThinkingTab({thinking, outline, openedOn, onReviewPage}: Props): React.JSX.Element {
  const {pages, ready, busy} = thinking;
  const {load, loading} = outline;
  useEffect(() => {
    if (!ready) {
      load();
    }
  }, [load, ready]);
  if (!ready) {
    return <EmptyState title="Thinking pages" text={loading ? 'Reading the outline…' : 'The outline could not be read.'} />;
  }
  if (pages.length === 0) {
    return (
      <EmptyState
        title="No thinking pages yet"
        text="A thinking page is a page after your text to think something through, with links to the sections it is about. Start one in the Review: open a comment, or tap in the left margin beside a heading or paragraph."
      />
    );
  }
  return (
    <PagedSection<ThinkingPage>
      header="Thinking pages"
      rows={pages}
      rowHeight={rowHeight}
      renderRow={page => {
        const here = openedOn !== null && openedOn >= page.page && openedOn <= page.lastPage;
        const where = page.lastPage > page.page ? `pages ${page.page + 1}–${page.lastPage + 1}` : `page ${page.page + 1}`;
        return (
          <View key={page.block.key} style={[styles.row, {height: rowHeight(page)}, here ? styles.here : null]}>
            <View style={styles.line}>
              <Text style={[styles.name, page.archived ? styles.muted : null]} numberOfLines={1}>
                {page.name}
              </Text>
              <Text style={styles.where}>{where}</Text>
              <View style={styles.spacer} />
              <TextLink label="Go to the page ›" accessibilityLabel={`Go to ${page.name}`} onPress={() => thinking.goTo(page)} disabled={busy} />
            </View>
            <View style={styles.sections}>
              {page.sections.length === 0 ? <Text style={[styles.section, styles.where]}>No linked section</Text> : null}
              {page.sections.map(section => {
                const at = section.page;
                return (
                  <View key={section.to} style={styles.section}>
                    {at === null ? (
                      <Text style={styles.where} numberOfLines={1}>{`${section.title}: section not found`}</Text>
                    ) : (
                      <TextLink
                        label={linkText(section.title, at)}
                        accessibilityLabel={`Show ${section.title} in the Review`}
                        onPress={() => onReviewPage(at)}
                      />
                    )}
                  </View>
                );
              })}
            </View>
            <TextChoices
              size="small"
              accessibilityLabel={`State of ${page.name}`}
              choices={STATE_CHOICES}
              value={page.archived ? 'archived' : 'open'}
              onChange={state => thinking.setArchived(page, state === 'archived')}
              disabled={busy}
            />
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  row: {
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  here: {
    borderWidth: 2,
    borderBottomWidth: 2,
    borderColor: COLORS.text,
    borderBottomColor: COLORS.text,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    height: LINE,
    gap: SPACING.sm,
  },
  name: {
    flexShrink: 1,
    fontSize: FONT.medium,
    fontWeight: '700',
    color: COLORS.text,
  },
  muted: {
    color: COLORS.muted,
  },
  where: {
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  spacer: {
    flex: 1,
  },
  sections: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  section: {
    width: `${100 / COLUMNS}%`,
    height: LINE,
    justifyContent: 'center',
    paddingRight: SPACING.sm,
  },
});
