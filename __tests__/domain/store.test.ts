import {createStore} from '../../src/domain/store';

describe('createStore', () => {
  it('gives the value and tells subscribers on set, until they leave', () => {
    const store = createStore<number | null>(null);
    const heard: Array<number | null> = [];
    const leave = store.subscribe(() => heard.push(store.get()));
    expect(store.get()).toBeNull();
    store.set(1);
    store.set(2);
    leave();
    store.set(3);
    expect(heard).toEqual([1, 2]);
    expect(store.get()).toBe(3);
  });

  it('lets a listener leave while being told', () => {
    const store = createStore(0);
    const calls: string[] = [];
    const leaveA = store.subscribe(() => {
      calls.push('a');
      leaveA();
    });
    store.subscribe(() => calls.push('b'));
    store.set(1);
    store.set(2);
    expect(calls).toEqual(['a', 'b', 'b']);
  });
});
