import {boundedLog} from '../../src/domain/boundedLog';

describe('boundedLog', () => {
  it('keeps the first entries and counts the rest', () => {
    const log = boundedLog<number>(2, 'first');
    [1, 2, 3, 4].forEach(log.add);
    expect(log.entries()).toEqual([1, 2]);
    expect(log.droppedCount()).toBe(2);
  });

  it('keeps the newest entries and counts the ones pushed out', () => {
    const log = boundedLog<number>(2, 'newest');
    [1, 2, 3, 4].forEach(log.add);
    expect(log.entries()).toEqual([3, 4]);
    expect(log.droppedCount()).toBe(2);
  });

  it('hands out copies and starts over on clear', () => {
    const log = boundedLog<number>(3, 'first');
    log.add(1);
    log.entries().push(99);
    expect(log.entries()).toEqual([1]);
    [2, 3, 4].forEach(log.add);
    log.clear();
    expect(log.entries()).toEqual([]);
    expect(log.droppedCount()).toBe(0);
    log.add(5);
    expect(log.entries()).toEqual([5]);
  });
});
