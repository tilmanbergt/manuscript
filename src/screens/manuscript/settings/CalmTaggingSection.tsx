/**
 * Settings → Diagnostics → Calm tagging (technical-design-drawn-numbers-and-index.md §4.2): the
 * strokes lost while tags ran, and the fallbacks, all on; each can be switched off if a NOTE version
 * misbehaves with it.
 */
import React, {useCallback, useState} from 'react';
import {calmLossLine, calmTaggingSwitches, setCalmTaggingSwitch, type CalmTaggingSwitch} from '../../../actions/calmTagging';
import Checkbox from '../../../ui/Checkbox';
import {Hint, Section} from './SettingsParts';

export default function CalmTaggingSection(): React.JSX.Element {
  const [switches, setSwitches] = useState(calmTaggingSwitches);
  const toggle = useCallback((key: CalmTaggingSwitch, on: boolean) => {
    setCalmTaggingSwitch(key, on);
    setSwitches(calmTaggingSwitches());
  }, []);
  return (
    <Section title="Calm tagging">
      <Hint>{calmLossLine()}</Hint>
      <Hint>
        Counts strokes written after the lasso closed that NOTE dropped while a tag ran. Strokes written while the lasso is
        read are never seen. All on; switch one off only if it misbehaves.
      </Hint>
      <Checkbox
        label="Notice strokes as they are written (fast lasso read, number first, loss count)"
        checked={switches.penUpRecord}
        onChange={on => toggle('penUpRecord', on)}
      />
      <Checkbox
        label="Find the mark from what was written"
        checked={switches.markFromRecord}
        onChange={on => toggle('markFromRecord', on)}
        disabled={!switches.penUpRecord}
      />
      <Checkbox label="Recognise in the background" checked={switches.backgroundRecognition} onChange={on => toggle('backgroundRecognition', on)} />
      <Checkbox label="Numbers as drawn lines" checked={switches.drawnNumbers} onChange={on => toggle('drawnNumbers', on)} />
      <Checkbox label="Handwriting in brackets [ ] becomes text" checked={switches.bracketText} onChange={on => toggle('bracketText', on)} />
    </Section>
  );
}
