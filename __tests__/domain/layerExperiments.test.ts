import {
  compareNumbers,
  layerExperimentsFileName,
  layersForResult,
  longTestLayerName,
  summarizeSteps,
  timingStats,
} from '../../src/domain/layerExperiments';
import {
  currentLayerId,
  freeCustomLayerId,
  isTestLayer,
  shortRandomId,
  testLayerName,
  type PageLayer,
} from '../../src/domain/layerNames';

const layer = (layerId: number, name: string, current = false): PageLayer => ({layerId, name, isVisible: true, isCurrentLayer: current});

describe('layer names', () => {
  it('finds the lowest free custom layer', () => {
    expect(freeCustomLayerId([layer(-1, 'Background'), layer(0, 'Main')])).toBe(1);
    expect(freeCustomLayerId([layer(0, 'Main'), layer(1, 'A'), layer(3, 'C')])).toBe(2);
    expect(freeCustomLayerId([layer(1, 'A'), layer(2, 'B'), layer(3, 'C')])).toBeNull();
  });

  it('makes six-character ids and test layer names', () => {
    expect(shortRandomId(() => 0)).toBe('aaaaaa');
    expect(shortRandomId(() => 0.999999)).toBe('999999');
    expect(testLayerName(() => 0)).toBe('ManuscriptID-test-aaaaaa');
    expect(isTestLayer({name: 'ManuscriptID-test-k3f9q2'})).toBe(true);
    expect(isTestLayer({name: 'ManuscriptID-k3f9q2'})).toBe(false);
  });

  it('reads the current layer', () => {
    expect(currentLayerId([layer(0, 'Main'), layer(2, 'B', true)])).toBe(2);
    expect(currentLayerId([layer(0, 'Main')])).toBeNull();
  });
});

describe('layer experiment results', () => {
  it('summarizes passed, failed and skipped steps', () => {
    expect(
      summarizeSteps([
        {id: 'X1', title: '', ok: true, ms: 1},
        {id: 'X2', title: '', ok: false, ms: 1},
        {id: 'X3', title: '', ok: null, ms: null},
      ]),
    ).toBe('2 checks, 1 passed, 1 skipped');
  });

  it('gives min, median and max', () => {
    expect(timingStats([30, 10, 20, 40])).toEqual({min: 10, median: 25, max: 40, count: 4});
    expect(timingStats([])).toBeNull();
  });

  it('compares element numbers', () => {
    expect(compareNumbers([1, 2, 3], [3, 2, 1])).toEqual({same: true, added: [], removed: []});
    expect(compareNumbers([1, 2, 3], [1, 2, 4])).toEqual({same: false, added: [4], removed: [3]});
  });

  it("keeps only the plugin's layer names", () => {
    expect(layersForResult([layer(0, 'Main'), layer(1, 'Ideen'), layer(2, 'ManuscriptID-test-aaaaaa')]).map(item => item.name)).toEqual([
      'Main',
      '[5 characters]',
      'ManuscriptID-test-aaaaaa',
    ]);
  });

  it('makes a 40-character name and a file name', () => {
    const long = longTestLayerName('ManuscriptID-test-aaaaaa');
    expect(long).toHaveLength(40);
    expect(long.startsWith('ManuscriptID-test-aaaaaa')).toBe(true);
    expect(layerExperimentsFileName('2026-11-30T10:00:00.000Z')).toBe('manuscript-layer-experiments-2026-11-30T10-00-00-000Z.json');
  });
});
