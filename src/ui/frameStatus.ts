/**
 * What a screen tells the user in its status line (technical-design-bottom-strip.md §3). Progress is
 * not one of these: it is a short text in the bottom row while the work runs (`ScreenFrame`).
 */
export interface FrameStatus {
  /**
   * - `result`: something was done; it goes by itself.
   * - `notice`: something to know or to do; it stays until it is put away or no longer holds.
   * - `error`: something went wrong; it also stays when the page is turned.
   */
  kind: 'result' | 'notice' | 'error';
  text: string;
  /** What can be done about it, as a link after the text ("Try again"). */
  action?: {label: string; onPress: () => void};
  /** A page the text names: the owner's screen offers to show it. */
  page?: number;
  /** Its × and, for a result, the time running out: the owner forgets the message. */
  onDismiss?: () => void;
}

/** For a state setter: a new step begins, and only an error outlives it. */
export const keepError = (current: FrameStatus | null): FrameStatus | null => (current?.kind === 'error' ? current : null);
