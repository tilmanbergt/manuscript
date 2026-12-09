/**
 * A value with listeners: `set` replaces it and tells every subscriber. For the few states that
 * live outside React and that screens follow (`useSyncExternalStore`). Pure.
 */
export type Store<T> = {
  get: () => T;
  set: (next: T) => void;
  /** Returns the function that ends the subscription. */
  subscribe: (listener: () => void) => () => void;
};

export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      value = next;
      Array.from(listeners).forEach(listener => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
