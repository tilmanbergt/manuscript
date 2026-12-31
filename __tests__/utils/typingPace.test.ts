import {summarizePerf} from '../../src/domain/perfLog';
import {clearPerf, perfLog} from '../../src/utils/perf';
import {typingPace} from '../../src/utils/typingPace';

describe('typingPace', () => {
  afterEach(() => jest.useRealTimers());

  it('asks now and then, one question at a time, and tells fast typing from slow', () => {
    jest.useFakeTimers();
    clearPerf();
    const done: Array<() => void> = [];
    const key = typingPace(answer => done.push(answer));
    key();
    for (let at = 0; at < 9; at++) {
      jest.advanceTimersByTime(100);
      key();
    }
    // The first one has no answer yet.
    expect(done).toHaveLength(1);
    done[0]();
    key();
    done[1]();
    jest.advanceTimersByTime(5000);
    key();
    done[2]();
    expect(summarizePerf(perfLog.entries()).map(({stage, count}) => [stage, count])).toEqual([['typing.slow', 2], ['typing.fast', 1]]);
  });
});
