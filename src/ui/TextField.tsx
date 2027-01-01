/**
 * The text field for words: Android's own, plus what Manuscript sets for a Bluetooth keyboard
 * (Settings → Advanced: y and z swapped). Set each time the field is entered, so a changed setting
 * counts at once.
 */
import React from 'react';
import {TextInput, type TextInputProps} from 'react-native';
import {getSettings} from '../storage/settingsFile';
import {swapYAndZ} from '../supernote/hardwareKeys';

export default function TextField({onFocus, ...props}: TextInputProps & {ref?: React.Ref<TextInput>}): React.JSX.Element {
  return (
    <TextInput
      {...props}
      onFocus={event => {
        swapYAndZ(event.nativeEvent.target, getSettings().keyboard.swapYAndZ);
        onFocus?.(event);
      }}
    />
  );
}
