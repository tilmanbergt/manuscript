import {HostQueue} from '../../src/domain/hostQueue';

const tick = () => new Promise(resolve => setImmediate(resolve));

describe('HostQueue', () => {
  it('runs jobs one at a time, in order', async () => {
    const queue = new HostQueue();
    const order: string[] = [];
    let finishFirst: () => void = () => undefined;
    queue.queue('a', () => new Promise<void>(resolve => {
      order.push('a start');
      finishFirst = () => {
        order.push('a end');
        resolve();
      };
    }));
    queue.queue('b', async () => {
      order.push('b');
    });
    await tick();
    expect(order).toEqual(['a start']);
    finishFirst();
    await tick();
    await tick();
    expect(order).toEqual(['a start', 'a end', 'b']);
  });

  it('starts nothing while held and catches up on release', async () => {
    const queue = new HostQueue();
    const ran: string[] = [];
    const release = queue.hold();
    queue.queue('a', async () => {
      ran.push('a');
    });
    await tick();
    expect(ran).toEqual([]);
    expect(queue.snapshot()).toMatchObject({queued: 1, held: true, deferredWhileHeld: 1});
    release();
    release();
    await tick();
    expect(ran).toEqual(['a']);
    expect(queue.held).toBe(false);
  });

  it('goes on after a failing job', async () => {
    const failures: string[] = [];
    const queue = new HostQueue(label => failures.push(label));
    const ran: string[] = [];
    queue.queue('bad', async () => {
      throw new Error('boom');
    });
    queue.queue('throws', () => {
      throw new Error('sync');
    });
    queue.queue('good', async () => {
      ran.push('good');
    });
    for (let index = 0; index < 6; index++) {
      await tick();
    }
    expect(failures).toEqual(['bad', 'throws']);
    expect(ran).toEqual(['good']);
    expect(queue.snapshot()).toMatchObject({done: 1, failed: 2});
  });

  it('names the job running and keeps how long the last jobs waited and ran', async () => {
    let now = 0;
    const queue = new HostQueue(() => undefined, () => now);
    let finish: () => void = () => undefined;
    queue.queue('recognize', () => new Promise<void>(resolve => (finish = resolve)));
    queue.queue('bracket.picture', async () => undefined);
    now = 400;
    expect(queue.runningJob()).toEqual({label: 'recognize', ms: 400});
    expect(queue.queued).toBe(1);
    now = 6000;
    finish();
    for (let index = 0; index < 6; index++) {
      await tick();
    }
    expect(queue.runningJob()).toBeNull();
    expect(queue.snapshot().lastJobs).toEqual([
      {label: 'recognize', waitedMs: 0, ranMs: 6000},
      {label: 'bracket.picture', waitedMs: 6000, ranMs: 0},
    ]);
  });
});
