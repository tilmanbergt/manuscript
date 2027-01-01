/**
 * A text that is edited where it stands: shown underlined, a tap turns it into a field that grows
 * with the text, Done keeps the new text, Cancel leaves the old one. Used for recognized text (tagged
 * text, comments) and for headings. The owner holds `editing`, because everything around the field waits
 * while it is open.
 */
import React, {useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import TextField from './TextField';
import TextLink from './TextLink';
import {COLORS, FONT, SPACING} from './theme';

interface Props {
  text: string;
  /** Shown in grey while there is no text. */
  placeholder?: string;
  /** What the text is, for the accessibility labels ("Text of ①", "Text of the comment"). */
  name: string;
  editing: boolean;
  onEditing: (editing: boolean) => void;
  /** The text as typed; null when the field was emptied. */
  onDone: (text: string | null) => void;
  /** Done needs a text (a heading can't be empty). */
  required?: boolean;
  disabled?: boolean;
  /** Links under the text while it isn't edited. */
  children?: React.ReactNode;
}

export default function EditableText({
  text,
  placeholder = '',
  name,
  editing,
  onEditing,
  onDone,
  required = false,
  disabled = false,
  children,
}: Props): React.JSX.Element {
  const [draft, setDraft] = useState(text);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!editing) {
      setDraft(text);
    }
  }, [editing, text]);
  const empty = draft.trim() === '';

  if (editing) {
    return (
      <View style={styles.box}>
        <TextField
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
            disabled={required && empty}
            onPress={() => {
              onDone(empty ? null : draft);
              onEditing(false);
            }}
          />
          <TextLink label="Cancel" onPress={() => onEditing(false)} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.box}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Correct the text of ${name}`}
        disabled={disabled}
        onPress={() => onEditing(true)}>
        <Text style={[styles.text, text ? null : styles.placeholder]}>{text || placeholder}</Text>
      </Pressable>
      {children ? <View style={styles.links}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    gap: SPACING.xs,
  },
  text: {
    fontSize: FONT.large,
    color: COLORS.text,
    borderBottomWidth: 1.5,
    borderBottomColor: COLORS.text,
    paddingBottom: 2,
  },
  placeholder: {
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
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: SPACING.lg,
  },
});
