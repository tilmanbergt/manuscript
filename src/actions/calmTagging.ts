/**
 * The calm-tagging switches of Settings → Diagnostics and their diagnostic section
 * (technical-design-pen-up-record.md §1, §6; technical-design-drawn-numbers-and-index.md §4.2).
 */
import type {ExperimentalSettings} from '../domain/settingsModel';
import {getSettings, updateSettings} from '../storage/settingsFile';
import {hostWorkSnapshot} from './hostWork';
import {penEditIndexSnapshot} from '../storage/penEditStore';
import {backgroundRecognitionSnapshot} from './backgroundRecognition';
import {bracketWatchSnapshot} from './bracketWatch';
import {deferredStrokeTagSnapshot, strokeLossLine} from './deferredStrokeTag';
import {markFromRecordSnapshot} from './markFromRecord';
import {applyPenUpRecordSetting, penUpRecordSnapshot} from './penUpRecord';
import {reviewOpenSnapshot} from './reviewOpenLog';

export type CalmTaggingSwitch = keyof ExperimentalSettings;

export function calmTaggingSwitches(): ExperimentalSettings {
  return getSettings().experimental;
}

export function setCalmTaggingSwitch(key: CalmTaggingSwitch, on: boolean): void {
  updateSettings(current => ({...current, experimental: {...current.experimental, [key]: on}}));
  applyPenUpRecordSetting();
}

/** For Settings → Diagnostics: strokes lost while tags ran, in this session. */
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
    brackets: bracketWatchSnapshot(),
    review: reviewOpenSnapshot(),
    tagLater: deferredStrokeTagSnapshot(),
    hostWork: hostWorkSnapshot(),
    index: penEditIndexSnapshot(),
  };
}
