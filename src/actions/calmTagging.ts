/**
 * The calm-tagging switches of Settings → Ink test and their diagnostic section
 * (technical-design-pen-up-record.md §1, §6).
 */
import type {ExperimentalSettings} from '../domain/settingsModel';
import {getSettings, updateSettings} from '../storage/settingsFile';
import {hostWorkSnapshot} from './hostWork';
import {backgroundRecognitionSnapshot} from './backgroundRecognition';
import {deferredStrokeTagSnapshot} from './deferredStrokeTag';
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

/** For Write Diagnostic Data: the switches and what each has done in this session. */
export function calmTaggingSnapshot(): Record<string, unknown> {
  return {
    switches: calmTaggingSwitches(),
    record: penUpRecordSnapshot(),
    marks: markFromRecordSnapshot(),
    recognition: backgroundRecognitionSnapshot(),
    tagLater: deferredStrokeTagSnapshot(),
    hostWork: hostWorkSnapshot(),
  };
}
