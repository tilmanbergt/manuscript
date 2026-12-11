import RNFS from 'react-native-fs';
import {NativeModules} from 'react-native';
import {PluginFileAPI} from 'sn-plugin-lib';
import type {Rect} from '../domain/textboxModel';
import {sdkErrorText, type SdkResponse} from './sdkResult';

/**
 * Pictures cut from a note page (technical-design-bracket-text.md §8): NOTE draws the page into a
 * PNG (`generateNotePng`, from the note file, white background, page pixels), and the plugin's
 * native module cuts each rectangle out of it into its own PNG. The page picture is deleted after.
 */

type CropModule = {
  cropPng?: (source: string, target: string, left: number, top: number, width: number, height: number) => Promise<{width: number; height: number}>;
};

const native = NativeModules.TextboxMetrics as CropModule | undefined;

export type PictureCut = {rect: Rect; target: string};

/** Writes each cut; returns the targets written. `pagePng`: where the page picture may go. */
export async function cutNotePictures(notePath: string, page: number, pagePng: string, cuts: PictureCut[]): Promise<{written: string[]; error: string | null}> {
  if (!native?.cropPng) {
    return {written: [], error: 'no cropPng in the native module'};
  }
  if (cuts.length === 0) {
    return {written: [], error: null};
  }
  try {
    const response = (await PluginFileAPI.generateNotePng({notePath, page, times: 1, pngPath: pagePng, type: 1})) as SdkResponse<boolean>;
    if (!response?.success || response.result === false) {
      return {written: [], error: 'generateNotePng: ' + sdkErrorText(response, 'failed')};
    }
    const written: string[] = [];
    let error: string | null = null;
    for (const cut of cuts) {
      try {
        const {left, top, right, bottom} = cut.rect;
        await native.cropPng(pagePng, cut.target, Math.round(left), Math.round(top), Math.round(right - left), Math.round(bottom - top));
        written.push(cut.target);
      } catch (cropError) {
        error = String(cropError);
      }
    }
    return {written, error};
  } catch (caught) {
    return {written: [], error: String(caught)};
  } finally {
    await RNFS.unlink(pagePng).catch(() => undefined);
  }
}
