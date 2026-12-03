/** Settings → Diagnostics: the version, Report a problem, the timings (Speed), the plugin's files (Storage) and the temporary experiments. */
import React, {useCallback, useEffect, useState} from 'react';
import {pluginStorage, runHousekeeping} from '../../../actions/housekeeping';
import {installAndikaTest, runFontExperiments} from '../../../actions/fontExperiments';
import {removeTestLayers, runLayerExperiments} from '../../../actions/layerExperiments';
import {currentVersionLine, writeProblemReport} from '../../../actions/problemReport';
import {installResultText} from '../../../domain/fontExperiments';
import {housekeepingResultText, storageSummaryText} from '../../../domain/housekeeping';
import {fileNameOf, userMessage} from '../../../domain/userMessage';
import Checkbox from '../../../ui/Checkbox';
import PillButton from '../../../ui/PillButton';
import type {ManuscriptReview} from '../useManuscriptReview';
import {Hint, Row, Section} from './SettingsParts';

export default function DiagnosticsSettings({review}: {review: ManuscriptReview}): React.JSX.Element {
  const {busy, timings} = review;
  const {update: updateTimings} = timings;
  useEffect(updateTimings, [updateTimings]);
  return (
    <>
      <ReportSection busy={busy} />
      <Section title="Speed">
        <Hint>
          Records how long reading pages, recognizing and applying take; Report a problem includes them. No text is in
          them.
        </Hint>
        <Hint>{timings.summary}</Hint>
        <Row>
          <PillButton size="small" label="Clear" disabled={busy} onPress={timings.clear} />
        </Row>
      </Section>
      <StorageSection busy={busy} />
      <FontExperimentsSection busy={busy} />
      <LayerExperimentsSection busy={busy} />
    </>
  );
}

/** Report a problem (technical-design-release-readiness.md §4): one file in EXPORT for a bug report. */
function ReportSection({busy}: {busy: boolean}): React.JSX.Element {
  const [includeText, setIncludeText] = useState(false);
  const [writing, setWriting] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const report = useCallback(() => {
    setWriting(true);
    setResult(null);
    writeProblemReport(includeText, setResult)
      .then(path => setResult(`Saved to EXPORT: ${fileNameOf(path)}. Attach it to your bug report.`))
      .catch(error => {
        console.warn('[Report] not written', String(error));
        setResult(userMessage(error, 'The report could not be written.'));
      })
      .finally(() => setWriting(false));
  }, [includeText]);
  return (
    <Section title="Report a problem">
      <Hint>{currentVersionLine()}</Hint>
      <Hint>
        Writes one file to EXPORT for a bug report: versions, settings, the last marks read, the tagged texts and
        layers of every page, timings and errors. Your text only if ticked.
      </Hint>
      <Checkbox label="Include the text of this page" checked={includeText} onChange={setIncludeText} disabled={writing} />
      <Row>
        <PillButton size="small" label={writing ? 'Writing…' : 'Report a problem'} disabled={busy || writing} onPress={report} />
      </Row>
      {result ? <Hint>{result}</Hint> : null}
    </Section>
  );
}

/** Storage (technical-design-housekeeping.md §3): the plugin folder's size and Clean up now. */
function StorageSection({busy}: {busy: boolean}): React.JSX.Element {
  const [summary, setSummary] = useState('Counting the plugin files…');
  const [result, setResult] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const count = useCallback(() => {
    pluginStorage()
      .then(storage => setSummary(storageSummaryText(storage)))
      .catch(error => {
        console.warn('[Housekeeping] storage not counted', String(error));
        setSummary('The plugin files could not be counted.');
      });
  }, []);
  useEffect(count, [count]);
  const clean = useCallback(() => {
    setCleaning(true);
    runHousekeeping()
      .then(removed => setResult(housekeepingResultText(removed)))
      .finally(() => {
        setCleaning(false);
        count();
      });
  }, [count]);
  return (
    <Section title="Storage">
      <Hint>
        The plugin removes applied and dropped pen edits after 3 days and keeps the 3 newest backups of the last 14
        days. Clean up now does it at once.
      </Hint>
      <Hint>{summary}</Hint>
      {result ? <Hint>{result}</Hint> : null}
      <Row>
        <PillButton size="small" label="Clean up now" disabled={busy || cleaning} onPress={clean} />
      </Row>
    </Section>
  );
}

/**
 * TEMPORARY - Layer experiments (technical-design-page-shift-fix.md §4): measures the layer API for
 * the page-id design. Removed before the next release (RELEASING.md). The first tap arms it, the
 * second runs it, because it writes test layers and a scratch page to the open note.
 */
function LayerExperimentsSection({busy}: {busy: boolean}): React.JSX.Element {
  const [keep, setKeep] = useState(false);
  const [armed, setArmed] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const run = useCallback(() => {
    if (!armed) {
      setArmed(true);
      setResult('Tap again to run on this note.');
      return;
    }
    setArmed(false);
    setRunning(true);
    runLayerExperiments(keep, setResult)
      .then(({path, summary}) =>
        setResult(
          `${summary}. Saved to EXPORT: ${fileNameOf(path)}.${keep ? ' The test layer stays on this page: look at the layer panel, then Remove test layers.' : ''}`,
        ),
      )
      .catch(error => {
        console.warn('[LayerExperiments] not run', String(error));
        setResult(userMessage(error, 'The layer experiments could not run.'));
      })
      .finally(() => setRunning(false));
  }, [armed, keep]);
  const remove = useCallback(() => {
    setArmed(false);
    setRunning(true);
    removeTestLayers(setResult)
      .then(count => setResult(count > 0 ? `Removed ${count} test layer${count === 1 ? '' : 's'}.` : 'No test layers found.'))
      .catch(error => {
        console.warn('[LayerExperiments] test layers not removed', String(error));
        setResult(userMessage(error, 'The test layers could not be removed.'));
      })
      .finally(() => setRunning(false));
  }, []);
  return (
    <Section title="Layer experiments (temporary)">
      <Hint>Writes test layers and a scratch page to this note, then removes them. Use a test note.</Hint>
      <Checkbox label="Keep the test layer on this page" checked={keep} onChange={setKeep} disabled={running} />
      <Row>
        <PillButton size="small" label={running ? 'Running…' : armed ? 'Tap again to run' : 'Layer experiments'} disabled={busy || running} onPress={run} />
        <PillButton size="small" label="Remove test layers" disabled={busy || running} onPress={remove} />
      </Row>
      {result ? <Hint>{result}</Hint> : null}
    </Section>
  );
}

/**
 * TEMPORARY - Font experiments (technical-design-fonts-layout.md §6, S0): checks the font design's
 * assumptions on the device. Removed before the next release (RELEASING.md). Run only reads and
 * writes its result to EXPORT; Install Andika (test) copies the bundled font into MyStyle/fonts.
 */
function FontExperimentsSection({busy}: {busy: boolean}): React.JSX.Element {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const run = useCallback(() => {
    setRunning(true);
    runFontExperiments(setResult)
      .then(({path, summary}) => setResult(`${summary}. Saved to EXPORT: ${fileNameOf(path)}.`))
      .catch(error => {
        console.warn('[FontExperiments] not run', String(error));
        setResult(userMessage(error, 'The font experiments could not run.'));
      })
      .finally(() => setRunning(false));
  }, []);
  const install = useCallback(() => {
    setRunning(true);
    setResult('Copying Andika…');
    installAndikaTest()
      .then(outcome => setResult(installResultText(outcome)))
      .catch(error => {
        console.warn('[FontExperiments] install failed', String(error));
        setResult(userMessage(error, 'Andika could not be copied.'));
      })
      .finally(() => setRunning(false));
  }, []);
  return (
    <Section title="Font experiments (temporary)">
      <Hint>
        Font experiments reads the font folders and this page's textboxes and saves the results to EXPORT. Install
        Andika (test) copies the bundled Andika into MyStyle/fonts; it never replaces a file there.
      </Hint>
      <Row>
        <PillButton size="small" label={running ? 'Running…' : 'Font experiments'} disabled={busy || running} onPress={run} />
        <PillButton size="small" label="Install Andika (test)" disabled={busy || running} onPress={install} />
      </Row>
      {result ? <Hint>{result}</Hint> : null}
    </Section>
  );
}
