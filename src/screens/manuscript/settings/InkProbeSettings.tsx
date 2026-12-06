/**
 * Settings → Ink test (technical-design-ink-timing-probe.md §4): record the pen timeline, start the
 * timed runs on the current page, see the newest runs. Meant for a test note.
 */
import React, {useCallback, useEffect, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {
  checkBufferAgainstPage,
  hostRecordingLine,
  isRecording,
  isSavingBeforeInsert,
  probeChanged,
  latestBufferCheck,
  probeBusyText,
  probeRuns,
  setPenTimeline,
  setSaveBeforeInsert,
  startProbeRun,
  subscribeInkProbe,
} from '../../../actions/inkProbe';
import {countsLine, type ProbeKind} from '../../../domain/inkProbe';
import {bufferCheckLine, existenceLine} from '../../../domain/penUpBuffer';
import {copyLastStroke, lastWriteTest, refreshAfterSave} from '../../../actions/inkProbeRecord';
import {calmLossLine, calmTaggingSwitches, nextInsertDelay, setCalmTaggingSwitch, setTimingTest, timingTests} from '../../../actions/calmTagging';
import Checkbox from '../../../ui/Checkbox';
import PillButton from '../../../ui/PillButton';
import {COLORS, FONT, SPACING} from '../../../ui/theme';
import ProbeResult, {runTitle} from '../../inkProbe/ProbeResult';
import {Hint, Row, Section} from './SettingsParts';

const WRITE_RUNS: ProbeKind[] = ['W0', 'W1', 'W2', 'W3', 'W4', 'W6'];
const RECOGNITION_RUNS: ProbeKind[] = ['R1', 'R2'];
/** Runs listed below the buttons. */
const LISTED_RUNS = 3;

function useInkProbeState() {
  const read = () => ({recording: isRecording(), busy: probeBusyText(), runs: probeRuns(), host: hostRecordingLine(), check: latestBufferCheck(), saveFirst: isSavingBeforeInsert(), writeTest: lastWriteTest(), calm: calmTaggingSwitches(), timing: timingTests(), loss: calmLossLine()});
  const [state, setState] = useState(read);
  useEffect(() => subscribeInkProbe(() => setState(read())), []);
  return state;
}

export default function InkProbeSettings(): React.JSX.Element {
  const {recording, busy, runs, host, check, saveFirst, writeTest, calm, timing, loss} = useInkProbeState();
  const toggle = useCallback((key: 'penUpRecord' | 'markFromRecord' | 'backgroundRecognition' | 'insertFirst' | 'drawnNumbers', on: boolean) => {
    setCalmTaggingSwitch(key, on);
    probeChanged();
  }, []);
  const setTiming = useCallback((patch: Parameters<typeof setTimingTest>[0]) => {
    setTimingTest(patch);
    probeChanged();
  }, []);
  const [testing, setTesting] = useState(false);
  const runTest = useCallback((test: () => Promise<unknown>) => {
    setTesting(true);
    test()
      .catch(() => undefined)
      .finally(() => {
        setTesting(false);
        probeChanged();
      });
  }, []);
  const [keepOpen, setKeepOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const runCheck = useCallback(() => {
    setChecking(true);
    setCheckMessage(null);
    checkBufferAgainstPage()
      .then(result => setCheckMessage(typeof result === 'string' ? result : null))
      .finally(() => setChecking(false));
  }, []);
  const start = useCallback(
    (kind: ProbeKind) => {
      setMessage(null);
      startProbeRun(kind, {keepCardOpen: keepOpen}).then(setMessage);
    },
    [keepOpen],
  );
  if (openRun) {
    return (
      <View style={styles.body}>
        <ProbeResult runId={openRun} />
        <Row>
          <PillButton size="small" label="‹ All runs" onPress={() => setOpenRun(null)} />
        </Row>
      </View>
    );
  }
  const disabled = !recording || !!busy;
  return (
    <View style={styles.body}>
      <Section title="Calm tagging (experimental)">
        <Hint>
          Faster tags from what the plugin notes while you write. Each switch can be turned off on its own; with all off,
          tags work as before.
        </Hint>
        <Checkbox label="Fast lasso read (pen-up record)" checked={calm.penUpRecord} onChange={on => toggle('penUpRecord', on)} />
        <Checkbox
          label="Mark from the record (needs fast lasso read)"
          checked={calm.markFromRecord}
          onChange={on => toggle('markFromRecord', on)}
          disabled={!calm.penUpRecord}
        />
        <Checkbox label="Recognise in the background" checked={calm.backgroundRecognition} onChange={on => toggle('backgroundRecognition', on)} />
        <Checkbox
          label="Number first, tag strokes when the pen rests (needs fast lasso read)"
          checked={calm.insertFirst}
          onChange={on => toggle('insertFirst', on)}
          disabled={!calm.penUpRecord}
        />
        <Checkbox label="Numbers as drawn lines (not text boxes)" checked={calm.drawnNumbers} onChange={on => toggle('drawnNumbers', on)} />
        <Text style={styles.status}>{loss}</Text>
      </Section>
      <Section title="Timing tests (test note only)">
        <Hint>
          Each changes how a Number first tag runs, to see where its time goes. Write Diagnostic Data after a few tags.
        </Hint>
        <Checkbox
          label="Measure how long NOTE stays busy (4 s before the insert)"
          checked={timing.busyProbe}
          onChange={on => setTiming({busyProbe: on})}
          disabled={!calm.insertFirst}
        />
        <Checkbox label="No save before the insert" checked={timing.noPresave} onChange={on => setTiming({noPresave: on})} disabled={!calm.insertFirst} />
        <Checkbox
          label="Write the index after the insert"
          checked={timing.indexAfterInsert}
          onChange={on => setTiming({indexAfterInsert: on})}
          disabled={!calm.insertFirst}
        />
        <Checkbox
          label="Insert rings and numbers separately"
          checked={timing.splitInsert}
          onChange={on => setTiming({splitInsert: on})}
          disabled={!calm.insertFirst}
        />
        <Row>
          <PillButton
            size="small"
            label={`Insert after the lasso: ${timing.insertDelayMs === 0 ? 'at once' : `${timing.insertDelayMs / 1000} s`}`}
            disabled={!calm.insertFirst}
            onPress={() => setTiming({insertDelayMs: nextInsertDelay(timing.insertDelayMs)})}
          />
        </Row>
      </Section>
      <Section title="Writing while the plugin works">
        <Hint>
          Use a test note. A run starts on the page shown and closes this card: write short dashes | | | left to
          right for a bit more than 30 s. The first dash after 30 s ends it and opens the card with the result.
        </Hint>
        <Checkbox label="Record pen timeline (every pen-up; no text)" checked={recording} onChange={setPenTimeline} disabled={!!busy} />
        <Checkbox label="Keep this card open while it runs" checked={keepOpen} onChange={setKeepOpen} disabled={!!busy} />
      </Section>
      <Section title="Runs">
        <Hint>W0 nothing · W1 change an element · W2 insert one · W3 save · W4 read the page, every 3 s · W6 as W2, each insert waits until the pen rests</Hint>
        <Row>
          {WRITE_RUNS.map(kind => (
            <PillButton key={kind} size="small" label={kind} disabled={disabled} onPress={() => start(kind)} />
          ))}
        </Row>
        <Hint>R1 recognize the newest tagged text of the page again and again · R2 the same, cancelled at every pen-up</Hint>
        <Row>
          {RECOGNITION_RUNS.map(kind => (
            <PillButton key={kind} size="small" label={kind} disabled={disabled} onPress={() => start(kind)} />
          ))}
        </Row>
        {busy || message ? <Text style={styles.status}>{busy ?? message}</Text> : null}
      </Section>
      <Section title="Pen-up buffer">
        <Hint>
          While recording, the plugin also notes the pen tool, its own life events and when its timers stall. Check buffer
          compares the pen-ups of the page shown with its strokes: after erasing, undo or moving with the lasso.
        </Hint>
        <Text style={styles.status}>{host}</Text>
        <Row>
          <PillButton size="small" label={checking ? 'Checking…' : 'Check buffer'} disabled={!recording || checking} onPress={runCheck} />
        </Row>
        {checkMessage || check ? <Text style={styles.status}>{checkMessage ?? (check ? bufferCheckLine(check) : '')}</Text> : null}
        {!checkMessage && check?.existence ? <Text style={styles.status}>Still there? {existenceLine(check.existence)}</Text> : null}
        {!checkMessage && check?.existence?.probes.find(probe => probe.got)?.got ? (
          <Text style={styles.status}>Element by number: {check.existence.probes.find(probe => probe.got)?.got?.join(' · ')}</Text>
        ) : null}
      </Section>
      <Section title="Tagging and write tests (test note only)">
        <Checkbox label="Save right before a tag's insert" checked={saveFirst} onChange={setSaveBeforeInsert} disabled={!recording} />
        <Hint>
          Copy last stroke writes the newest dash of this page again, 60 px to the right. Save + reload and Save + jump close this card,
          save and refresh the page: do the numbers of the last tag show, and do dashes written since stay?
        </Hint>
        <Row>
          <PillButton size="small" label="Copy last stroke" disabled={!recording || testing} onPress={() => runTest(copyLastStroke)} />
          <PillButton size="small" label="Save + reload" disabled={!recording || testing} onPress={() => runTest(() => refreshAfterSave('reload'))} />
          <PillButton size="small" label="Save + jump" disabled={!recording || testing} onPress={() => runTest(() => refreshAfterSave('jump'))} />
        </Row>
        {writeTest ? <Text style={styles.status}>{`${writeTest.name}: ${writeTest.result}`}</Text> : null}
      </Section>
      <Section title="Newest runs">
        {runs.length === 0 ? <Hint>No runs yet. While recording, every tag is a run too (W5).</Hint> : null}
        {runs.slice(0, LISTED_RUNS).map(run => (
          <View key={run.id} style={styles.runRow}>
            <Text style={styles.runText} numberOfLines={2}>
              {runTitle(run)}
              {run.counts ? ` · ${countsLine(run.counts)}` : ''}
            </Text>
            <PillButton size="small" label="Open" onPress={() => setOpenRun(run.id)} />
          </View>
        ))}
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  body: {flex: 1, gap: SPACING.xl},
  status: {fontSize: FONT.small, color: COLORS.text},
  runRow: {flexDirection: 'row', alignItems: 'center', gap: SPACING.md},
  runText: {flex: 1, fontSize: FONT.small, color: COLORS.text},
});
