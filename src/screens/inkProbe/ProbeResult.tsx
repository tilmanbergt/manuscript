/**
 * One ink test run's result (technical-design-ink-timing-probe.md §4): its counts, where the
 * strokes not in the file were written, and Check again (the file read once more, after a page
 * flip). Shown by App as a card after a run with the card closed, and inside Settings → Ink test.
 */
import React, {useCallback, useEffect, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {checkRunAgain, findProbeRun, subscribeInkProbe} from '../../actions/inkProbe';
import {existenceLine, pointsCheckLine} from '../../domain/penUpBuffer';
import {countsLine, lassoPartsLine, missingByPhase, PROBE_LABELS, tagBufferLine, writtenLine, timerGapsLine, waitsLine, type ProbeRun} from '../../domain/inkProbe';
import PillButton from '../../ui/PillButton';
import {COLORS, FONT, SPACING} from '../../ui/theme';

/** Phases listed at most. */
const MAX_PHASES = 6;

export function runTitle(run: ProbeRun): string {
  const time = new Date(run.startedAt).toTimeString().slice(0, 5);
  return `${run.kind} ${PROBE_LABELS[run.kind]} · ${time}${run.cardOpen ? ' · card open' : ''}`;
}

/** The run as it is now: it changes while its audit or Check again runs. */
export function useProbeRun(runId: string): ProbeRun | null {
  const [run, setRun] = useState(() => findProbeRun(runId));
  useEffect(() => subscribeInkProbe(() => setRun(findProbeRun(runId) ? {...findProbeRun(runId)!} : null)), [runId]);
  return run;
}

function median(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export default function ProbeResult({runId}: {runId: string}): React.JSX.Element {
  const run = useProbeRun(runId);
  const [checking, setChecking] = useState(false);
  const checkAgain = useCallback(() => {
    setChecking(true);
    checkRunAgain(runId).finally(() => setChecking(false));
  }, [runId]);
  if (!run) {
    return <Text style={styles.line}>This run is no longer kept.</Text>;
  }
  const missing = missingByPhase(run.rows, !!run.countsAgain).slice(0, MAX_PHASES);
  const cancel = median(run.cancelMs);
  return (
    <View style={styles.box}>
      <Text style={styles.title}>{runTitle(run)}</Text>
      <Text style={styles.line}>{run.counts ? countsLine(run.counts) : run.endedAt ? 'Checking the page…' : 'Running…'}</Text>
      {run.countsAgain ? <Text style={styles.line}>Checked again: {countsLine(run.countsAgain)}</Text> : null}
      {missing.map(item => (
        <Text key={item.phase} style={styles.detail}>
          {item.count} not in file · {item.phase}
        </Text>
      ))}
      {run.kind !== 'W0' && run.kind !== 'W5' ? (
        <Text style={styles.detail}>
          Calls: {run.calls}
          {run.failedCalls > 0 ? ` · ${run.failedCalls} failed` : ''}
          {cancel !== null ? ` · cancel took ${cancel} ms (median of ${run.cancelMs.length})` : ''}
        </Text>
      ) : null}
      {waitsLine(run.waitMs) ? <Text style={styles.detail}>{waitsLine(run.waitMs)}</Text> : null}
      {timerGapsLine(run.timerGaps) ? <Text style={styles.detail}>{timerGapsLine(run.timerGaps)}</Text> : null}
      {tagBufferLine(run.buffer) ? <Text style={styles.detail}>{tagBufferLine(run.buffer)}</Text> : null}
      {lassoPartsLine(run.buffer) ? <Text style={styles.detail}>{lassoPartsLine(run.buffer)}</Text> : null}
      {pointsCheckLine(run.buffer?.points ?? undefined) ? <Text style={styles.detail}>{pointsCheckLine(run.buffer?.points ?? undefined)}</Text> : null}
      {writtenLine(run.buffer) ? <Text style={styles.detail}>{writtenLine(run.buffer)}</Text> : null}
      {run.existence ? <Text style={styles.detail}>Still there? {existenceLine(run.existence)}</Text> : null}
      {run.matchedBy ? (
        <Text style={styles.detail}>
          Found in file by id {run.matchedBy.uuid} · by place {run.matchedBy.rect}
        </Text>
      ) : null}
      {run.error ? <Text style={styles.detail}>Stopped: {run.error}</Text> : null}
      {run.auditError ? <Text style={styles.detail}>The page could not be read: {run.auditError}</Text> : null}
      <Text style={styles.hint}>
        Count the dashes you see now. Flip to another page and back, count again, then Check again. Send both counts
        with Write Diagnostic Data.
      </Text>
      <View style={styles.row}>
        <PillButton size="small" label={checking ? 'Checking…' : 'Check again'} disabled={checking || !run.counts} onPress={checkAgain} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {gap: SPACING.sm},
  title: {fontSize: FONT.medium, fontWeight: '700', color: COLORS.text},
  line: {fontSize: FONT.medium, color: COLORS.text},
  detail: {fontSize: FONT.small, color: COLORS.text},
  hint: {fontSize: FONT.small, color: COLORS.muted, lineHeight: 21},
  row: {flexDirection: 'row', gap: SPACING.md},
});
