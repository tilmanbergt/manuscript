/**
 * The way into the typing screen (technical-design-typing-screen.md §4.1): the link, or what typing waits for with
 * a link that leads there.
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import type {Hit} from '../../../../domain/pageView/pageViewHits';
import TextLink from '../../../../ui/TextLink';
import {SPACING} from '../../../../ui/theme';
import type {TypingOffer} from '../../typing/useTyping';
import {partStyles} from './changeParts';

interface Props {
  label: string;
  offer: TypingOffer;
  disabled: boolean;
  /** Opens the edit that is in the way. */
  onOpen: (hit: Hit) => void;
}

export default function TypingLink({label, offer, disabled, onOpen}: Props): React.JSX.Element {
  const {wait, refused} = offer;
  if (wait) {
    return (
      <View style={styles.wait}>
        <Text style={partStyles.hint}>{wait.text}</Text>
        <TextLink label={wait.go} onPress={() => onOpen(wait.open)} disabled={disabled} />
      </View>
    );
  }
  return (
    <View style={styles.wait}>
      {refused ? <Text style={partStyles.hint}>{refused}</Text> : null}
      <TextLink label={label} onPress={() => {
          offer.begin();
        }} disabled={disabled || offer.disabled} />
    </View>
  );
}

const styles = StyleSheet.create({
  wait: {
    gap: SPACING.xs,
    alignItems: 'flex-start',
  },
});
