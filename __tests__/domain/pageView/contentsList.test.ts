import type {OutlineBlock} from '../../../src/domain/outlineModel';
import {contentsList} from '../../../src/domain/pageView/contentsList';

const block = (key: string, page: number, level: number | null = null, pendingEdits = 0): OutlineBlock => ({
  key,
  tagId: null,
  page,
  numInPage: 0,
  text: level ? `${'#'.repeat(level)} ${key}` : key,
  firstLine: key,
  lastLine: '',
  kind: level ? 'heading' : 'paragraph',
  level,
  fileSource: null,
  aside: false,
  thinking: null,
  sourceBlock: null,
  piece: 0,
  placeholder: false,
  status: 'open',
  pendingEdits,
  rect: {left: 0, top: 0, right: 100, bottom: 100},
});

describe('contentsList', () => {
  it('lists the headings with their page, depth and edits', () => {
    const lines = contentsList([block('Intro', 0, 1), block('p1', 0, null, 2), block('Part', 2, 2), block('p2', 3, null, 1)]);
    const shown = lines.filter(line => !line.key.startsWith('#'));
    expect(shown.map(line => [line.title, line.page])).toEqual([
      ['Intro', 0],
      ['Part', 2],
    ]);
    expect(shown[1].depth).toBeGreaterThan(shown[0].depth);
    expect(shown[0].edits).toBe(2);
  });

  it('lists the pages by their first words when there are no headings', () => {
    expect(contentsList([block('first', 0, null, 1), block('second', 0), block('third', 1)])).toEqual([
      {key: '#page:0', title: 'first', depth: 0, page: 0, edits: 1},
      {key: '#page:1', title: 'third', depth: 0, page: 1, edits: 0},
    ]);
  });
});
