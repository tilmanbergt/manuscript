/**
 * How well typing keeps up, for the timings in the problem report: while typing, how long an answer
 * from the screen takes, apart for fast and slow typing. If the answers get slow with fast typing,
 * work piles up between the keys and the screen; if they stay fast while the letters come late, the
 * display is what takes the time.
 */
import {startTiming} from './perf';

const ASK_EVERY_MS = 500;
/** From this many keys within a second on, typing counts as fast. */
const FAST_KEYS = 5;

/** To be called with every key. `ask` calls back once everything sent to the screen before it is done. */
export function typingPace(ask: (done: () => void) => void): () => void {
  /** When the last keys came, newest last. */
  let keys: number[] = [];
  let askedAt = 0;
  let waiting = false;
  return () => {
    const at = Date.now();
    keys = [...keys.slice(1 - FAST_KEYS), at];
    if (waiting || at - askedAt < ASK_EVERY_MS) {
      return;
    }
    waiting = true;
    askedAt = at;
    const fast = keys.length === FAST_KEYS && at - keys[0] <= 1000;
    const end = startTiming(fast ? 'typing.fast' : 'typing.slow');
    ask(() => {
      waiting = false;
      end();
    });
  };
}
