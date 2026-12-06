/**
 * The calm-tagging switches of Settings → Ink test and their diagnostic section
 * (technical-design-pen-up-record.md §1, §6).
 */
import {INSERT_DELAYS_MS, type ExperimentalSettings, type TimingTests} from '../domain/settingsModel';
import {getSettings, updateSettings} from '../storage/settingsFile';
import {hostWorkSnapshot} from './hostWork';
import {penEditIndexSnapshot} from '../storage/penEditStore';
import {backgroundRecognitionSnapshot} from './backgroundRecognition';
import {deferredStrokeTagSnapshot, strokeLossLine} from './deferredStrokeTag';
import {markFromRecordSnapshot} from './markFromRecord';
import {applyPenUpRecordSetting, penUpRecordSnapshot} from './penUpRecord';

export type CalmTaggingSwitch = keyof ExperimentalSettings;

export function calmTaggingSwitches(): ExperimentalSettings {
  return getSettings().experimental;
}

export function setCalmTaggingSwitch(key: CalmTaggingSwitch, on: boolean): void {
  updateSettings(current => ({...current, experimental: {...current.experimental, [key]: on}}));
  applyPenUpRecordSetting();
}

export function timingTests(): TimingTests {
  return getSettings().diagnostics.timing;
}

export function setTimingTest(patch: Partial<TimingTests>): void {
  updateSettings(current => ({...current, diagnostics: {...current.diagnostics, timing: {...current.diagnostics.timing, ...patch}}}));
}

/** The next insert delay of the timing test (0 → 1 → 2 → 3 s → 0). */
export function nextInsertDelay(current: number): number {
  const index = INSERT_DELAYS_MS.indexOf(current);
  return INSERT_DELAYS_MS[(index + 1) % INSERT_DELAYS_MS.length];
}

/** For Settings → Ink test: strokes lost while tags ran, in this session. */
export function calmLossLine(): string {
  return strokeLossLine();
}

/** For Write Diagnostic Data: the switches and what each has done in this session. */
export function calmTaggingSnapshot(): Record<string, unknown> {
  return {
    switches: calmTaggingSwitches(),
    record: penUpRecordSnapshot(),
    marks: markFromRecordSnapshot(),
    recognition: backgroundRecognitionSnapshot(),
    tagLater: deferredStrokeTagSnapshot(),
    hostWork: hostWorkSnapshot(),
    index: penEditIndexSnapshot(),
  };
}
