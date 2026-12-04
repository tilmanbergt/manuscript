import {PluginManager} from 'sn-plugin-lib';

/**
 * The pen-up listener of the ink timing probe (technical-design-ink-timing-probe.md §4): NOTE
 * calls it after every stroke with the new elements. Registered only while the user records the
 * pen timeline; the callback must stay tiny, it runs on every stroke.
 */
const PEN_UP_EVENT = 'event_pen_up';
/** Registration order "always last": other plugins' listeners go first. */
const ORDER_LAST = 2;

let subscription: {remove: () => void} | null = null;

export function isListeningToPenUps(): boolean {
  return subscription !== null;
}

/** Registers the listener once; `onPenUp` gets the raw payload and the time it arrived. */
export function listenToPenUps(onPenUp: (payload: unknown, at: number) => void): boolean {
  if (subscription) {
    return true;
  }
  try {
    subscription = PluginManager.registerEventListener(PEN_UP_EVENT, ORDER_LAST, {
      onMsg: (msg: unknown) => onPenUp(msg, Date.now()),
    });
    return true;
  } catch (error) {
    console.warn('[PenUpListener] not registered', String(error));
    subscription = null;
    return false;
  }
}

export function stopListeningToPenUps(): void {
  try {
    subscription?.remove();
  } catch (error) {
    console.warn('[PenUpListener] not removed', String(error));
  }
  subscription = null;
}

let lifeSubscription: {remove: () => void} | null = null;

/**
 * The plugin's life events (`registerPluginLifeListener`: 2 view in the foreground, 3 no view,
 * still running), for probe round 2 (technical-design-ink-timing-probe.md §11). The SDK replays
 * the last event to a new listener.
 */
export function listenToLife(onLife: (message: unknown, at: number) => void): boolean {
  if (lifeSubscription) {
    return true;
  }
  try {
    lifeSubscription = PluginManager.registerPluginLifeListener({onMsg: (msg: unknown) => onLife(msg, Date.now())});
    return true;
  } catch (error) {
    console.warn('[PenUpListener] life listener not registered', String(error));
    lifeSubscription = null;
    return false;
  }
}

export function stopListeningToLife(): void {
  try {
    lifeSubscription?.remove();
  } catch (error) {
    console.warn('[PenUpListener] life listener not removed', String(error));
  }
  lifeSubscription = null;
}
