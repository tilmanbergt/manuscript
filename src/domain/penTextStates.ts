/**
 * How the Review's pen-edit states take in news (technical-design-page-workspace-fixes.md F2, F4):
 * a background check's states and a recognition's result. Pure.
 */
import type {PenTextState} from './markerTypes';

const same = (a: PenTextState | undefined, b: PenTextState | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The states after a background check: each checked one replaces the known one, except while it is
 * being recognized here. Returns `current` itself when nothing differs, so an unchanged check
 * redraws nothing.
 */
export function mergeCheckedStates(
  current: Record<string, PenTextState>,
  checked: Record<string, PenTextState>,
): Record<string, PenTextState> {
  let next: Record<string, PenTextState> | null = null;
  Object.entries(checked).forEach(([id, state]) => {
    if (current[id]?.status === 'recognizing' || same(current[id], state)) {
      return;
    }
    next = next ?? {...current};
    next[id] = state;
  });
  return next ?? current;
}

/**
 * A recognition's report on a pen edit. It was built from the state when the recognition started,
 * so what the user did meanwhile wins: the edges always (a recognition never moves them), the
 * correction when it was typed while the text was being read (`correctedMeanwhile`).
 */
export function reportedState(current: PenTextState | undefined, reported: PenTextState, correctedMeanwhile: boolean): PenTextState {
  if (!current) {
    return reported;
  }
  return {
    ...reported,
    edges: current.edges,
    ...(correctedMeanwhile ? {correctedText: current.correctedText} : {}),
  };
}

/** Whether the pen edit's text is still to come (waiting or being recognized). */
export function isBeingRead(state: PenTextState | undefined): boolean {
  return !state || state.status === 'waiting' || state.status === 'recognizing';
}
