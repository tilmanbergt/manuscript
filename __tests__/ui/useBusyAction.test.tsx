import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {useBusyAction} from '../../src/ui/useBusyAction';

type Hook = ReturnType<typeof useBusyAction>;

function mount(): {current: () => Hook} {
  let hook!: Hook;
  function Probe(): null {
    hook = useBusyAction();
    return null;
  }
  act(() => {
    renderer.create(<Probe />);
  });
  return {current: () => hook};
}

describe('useBusyAction', () => {
  it('is busy with the progress text while working, then shows what onDone sets', async () => {
    const hook = mount();
    let finish!: (value: string) => void;
    act(() => {
      hook.current().run('Working…', report => {
        report('Half way');
        return new Promise<string>(resolve => (finish = resolve));
      }, {fallback: 'Failed.', log: ['Test', 'failed'], onDone: text => hook.current().setStatus({kind: 'result', text})});
    });
    expect(hook.current().busy).toBe(true);
    expect(hook.current().progress).toBe('Half way');
    expect(hook.current().status).toBeNull();
    await act(async () => finish('Done.'));
    expect(hook.current().busy).toBe(false);
    expect(hook.current().progress).toBeNull();
    expect(hook.current().status).toMatchObject({kind: 'result', text: 'Done.'});
  });

  it('logs a failure and shows its message, or the fallback, through errorText', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const hook = mount();
    await act(async () => {
      hook.current().run('Working…', () => Promise.reject(new Error("Can't write the file.")), {
        fallback: 'Failed.',
        log: ['Test', 'failed'],
        errorText: message => `${message} Try again.`,
      });
    });
    expect(hook.current().status).toMatchObject({kind: 'error', text: "Can't write the file. Try again."});
    await act(async () => {
      hook.current().run('Working…', () => Promise.reject(new Error('')), {fallback: 'Failed.', log: ['Test', 'failed']});
    });
    expect(hook.current().status).toMatchObject({kind: 'error', text: 'Failed.'});
    expect(hook.current().busy).toBe(false);
    expect(warn).toHaveBeenCalledWith('[Test] failed', expect.any(String));
    warn.mockRestore();
  });
});
