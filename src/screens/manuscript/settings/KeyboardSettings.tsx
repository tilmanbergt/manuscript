/** Settings → Advanced → Bluetooth keyboard (technical-design-typing-screen.md §11). */
import React, {useState} from 'react';
import {getSettings, updateSettings} from '../../../storage/settingsFile';
import Checkbox from '../../../ui/Checkbox';
import {Hint, Section} from './SettingsParts';

export default function KeyboardSettings(): React.JSX.Element {
  const [swap, setSwap] = useState(() => getSettings().keyboard.swapYAndZ);
  return (
    <Section title="Bluetooth keyboard">
      <Checkbox
        label="Swap y and z"
        checked={swap}
        onChange={on => {
          setSwap(on);
          updateSettings(current => ({...current, keyboard: {...current.keyboard, swapYAndZ: on}}));
        }}
      />
      <Hint>
        Puts y and z where a German keyboard has them, in Manuscript's text fields. All other keys, the on-screen
        keyboard and NOTE's own textboxes stay as they are.
      </Hint>
    </Section>
  );
}
