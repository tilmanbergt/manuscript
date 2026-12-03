/** The card App opens after an ink test run with the plugin card closed (technical-design-ink-timing-probe.md §4). */
import React from 'react';
import ScreenFrame from '../../ui/ScreenFrame';
import ProbeResult from './ProbeResult';

export default function ProbeResultCard({runId, onClose}: {runId: string; onClose: () => void}): React.JSX.Element {
  return (
    <ScreenFrame title="Ink test" onClose={onClose} primary={{label: 'Done', onPress: onClose}} screenKey={`probe-${runId}`}>
      <ProbeResult runId={runId} />
    </ScreenFrame>
  );
}
