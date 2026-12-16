import type {PenEditRecognition} from './penEditModel';
import {normalizeRecognizedText} from './penEditText';

/** What the host's recognizer gave back for one tagged text. */
export type RecognizerAnswer = {
  text: string;
  /** The host's error; null when it worked. */
  error: string | null;
  ms: number;
  /** The recognition was stopped by a cancel (the Review closing), not by the handwriting. */
  cancelled: boolean;
};

/**
 * The reading to store for a recognizer answer, or null when there is nothing to store: a
 * cancelled recognition says nothing about the handwriting, so the tag keeps waiting and is read
 * again later instead of counting as failed. `keepRaw` keeps the answer as the host gave it beside
 * the text, for Write Diagnostic Data. Pure.
 */
export function readingToStore(answer: RecognizerAnswer, keepRaw = false): PenEditRecognition | null {
  if (answer.cancelled) {
    return null;
  }
  if (answer.error) {
    return {status: 'failed', text: '', error: answer.error, ms: answer.ms};
  }
  const text = normalizeRecognizedText(answer.text);
  return {status: text ? 'done' : 'empty', text, error: null, ms: answer.ms, ...(keepRaw ? {raw: answer.text} : {})};
}
