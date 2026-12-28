import {formatBlockTag, parseBlockTag} from '../../src/domain/blockTag';
import {buildOutline, type OutlineBlock} from '../../src/domain/outlineModel';
import {ELEMENT_TYPE_LINK, ELEMENT_TYPE_STROKE, TEXT_TYPE_NORMAL} from '../../src/domain/textboxModel';
import {homeOf, newThinkingPage, thinkingPages} from '../../src/domain/thinkingPages';

/**
 * Thinking pages on a note kept in memory (technical-design-thinking-pages.md §12): what is written, in
 * which order, and what stays when a step fails.
 */

type FakeElement = Record<string, any>;
let mockNote: FakeElement[][] = [];
const mockSteps: string[] = [];
let mockFail: string | null = null;
/** What NOTE does with a link it accepted. */
let mockLinkFate: 'kept' | 'dropped' | 'untagged' = 'kept';
const mockStep = (step: string) => {
  mockSteps.push(step);
  if (mockFail && step.startsWith(mockFail)) {
    throw new Error('NOTE said no.');
  }
};
const mockAdd = (page: number, element: FakeElement) =>
  mockNote[page].push({...element, layerNum: 0, numInPage: Math.max(0, ...mockNote[page].map(item => item.numInPage)) + 1});

jest.mock('sn-plugin-lib', () => ({PluginCommAPI: {}, PluginFileAPI: {}, PluginNoteAPI: {}, PluginManager: {}}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/utils/pause', () => ({pause: async () => undefined}));
jest.mock('../../src/supernote/noteElements', () => ({
  saveNote: async () => undefined,
  readNotePageCount: async () => mockNote.length,
  readPageSizeForDiagnostics: async () => ({width: 1404, height: 1872}),
  readPageElements: async (_note: string, page: number) => mockNote[page].map(element => ({...element})),
  modifyPageElements: async (_note: string, page: number, elements: FakeElement[]) => {
    for (const element of elements) {
      mockNote[page] = mockNote[page].map(item => (item.numInPage === element.numInPage ? element : item));
    }
  },
  deletePageElements: async (_note: string, page: number, nums: number[]) => {
    if (nums.length > 0) {
      mockStep(`delete ${page}`);
      mockNote[page] = mockNote[page].filter(item => !nums.includes(item.numInPage));
    }
  },
}));
jest.mock('../../src/supernote/noteTextInsertion', () => ({
  insertNotePages: async (_note: string, at: number, count: number) => {
    if (count > 0) {
      mockStep(`pages ${at}+${count}`);
      mockNote.splice(at, 0, ...Array.from({length: count}, () => []));
    }
  },
  removeNotePages: async (_note: string, pages: number[]) => {
    [...pages].sort((a, b) => b - a).forEach(page => mockNote.splice(page, 1));
  },
  appendNotePages: async (_note: string, at: number, count: number) => {
    mockStep(`pages ${at}+${count}`);
    mockNote.push(...Array.from({length: count}, () => []));
  },
  insertTextboxesIntoFile: async (_note: string, page: number, items: FakeElement[]) => {
    mockStep(`text ${page}`);
    items.forEach(item =>
      mockAdd(page, {type: 500, userData: item.userData, textBox: {...item.style, textContentFull: item.text, textRect: item.rect}}),
    );
  },
}));
jest.mock('../../src/supernote/noteLinkElements', () => ({
  insertLinks: async (_note: string, page: number, links: FakeElement[]) => {
    mockStep(`link ${page}`);
    if (mockLinkFate === 'dropped') {
      return;
    }
    links.forEach(({rect, destPage, text, userData}) =>
      mockAdd(page, {
        type: 600,
        userData: mockLinkFate === 'untagged' ? '' : userData,
        link: {X: rect.left, Y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top, destPage, showText: text},
      }),
    );
  },
}));
jest.mock('../../src/supernote/sdkElements', () => ({recycleElements: async () => undefined}));
jest.mock('../../src/supernote/textboxMetrics', () => ({measureTextboxHeight: async () => 60}));
jest.mock('../../src/storage/backupFile', () => ({backupBeforeChange: async () => ({backupPath: null})}));
jest.mock('../../src/actions/titleSync', () => ({
  // A NOTE title over each divider, with a recognizer rectangle that says nothing about its place.
  syncTitles: async (_note: string, pages: number[]) => {
    for (const page of pages) {
      const divider = mockNote[page].find(item => item.textBox && item.userData?.includes('"k":"a"'));
      if (divider && !mockNote[page].some(item => item.type === 100)) {
        const {left, top, right, bottom} = divider.textBox.textRect;
        mockAdd(page, {
          type: 100,
          title: {X: left, Y: top, width: right - left, height: bottom - top, page, style: 1, controlTrailNums: []},
          recognizeResult: {up_left_point_x: 0, up_left_point_y: 0, key_point_x: 0, key_point_y: 0, down_right_point_x: 1404, down_right_point_y: 1872},
        });
      }
    }
    return {added: 0, removed: 0, failed: []};
  },
}));
const mockScan = () => ({
  scannedPages: mockNote.map((_, page) => page),
  items: mockNote.flatMap((elements, page) =>
    elements
      .filter(element => element.type === 500)
      .map(element => ({
        page,
        numInPage: element.numInPage,
        rect: element.textBox.textRect,
        text: element.textBox.textContentFull,
        userData: element.userData,
      })),
  ),
  links: mockNote.flatMap((elements, page) => mockLinksOf(page, elements)),
});
const mockLinksOf = (page: number, elements: FakeElement[]) =>
  elements
    .filter(element => element.type === 600 && element.userData)
    .map(({numInPage, link, userData}) => ({
      page,
      numInPage,
      to: JSON.parse(userData.slice('tbt:b:'.length)).to,
      rect: {left: link.X, top: link.Y, right: link.X + link.width, bottom: link.Y + link.height},
      destPage: link.destPage,
      text: link.showText,
    }));
jest.mock('../../src/actions/textboxScan', () => ({
  linksOf: (page: number, elements: FakeElement[]) => mockLinksOf(page, elements),
  scanTextBoxes: async () => mockScan(),
}));
jest.mock('../../src/actions/noteEdit', () => ({
  eraseNote: async (id: string) => {
    mockStep(`erase ${id}`);
    return {backupPath: '/backups/c.json'};
  },
}));

import {syncLinks} from '../../src/actions/ownElements';
import {clearCacheForTests} from '../../src/actions/manuscriptCache';
import {writeChange, type NoteChange} from '../../src/actions/note/changeNote';
import {checkThinkingPlace, thinkingLink, thinkingMove, type MoveSource} from '../../src/actions/thinkingPages';

const textbox = (text: string, top: number, userData: string | null = null): FakeElement => ({
  type: TEXT_TYPE_NORMAL,
  userData,
  textBox: {textContentFull: text, textRect: {left: 100, top, right: 1100, bottom: top + 60}, fontSize: 30, fontPath: '/f.ttf'},
});
const stroke = (top: number): FakeElement => ({
  type: ELEMENT_TYPE_STROKE,
  recognizeResult: {up_left_point_x: 200, up_left_point_y: top, key_point_x: 0, key_point_y: 0, down_right_point_x: 300, down_right_point_y: top + 40},
});

const outline = () => buildOutline(mockScan().items as never, {}, {});
const pagesNow = () => thinkingPages(outline(), mockScan().links, mockNote.length);
const find = (text: string) => outline().find(block => block.text === text) as OutlineBlock;
const texts = (page: number) => mockNote[page].filter(item => item.textBox).map(item => item.textBox.textContentFull);
const links = (page: number) => mockNote[page].filter(item => item.type === ELEMENT_TYPE_LINK).map(item => item.link.showText);
const comment: MoveSource = {kind: 'comment', id: 'c1', text: 'What is responsibility?'};

const run = async (change: NoteChange) => {
  const {message, problem = false} = await writeChange(change);
  return {message, problem};
};

/** Moves with what the screens would pass now; the target by its number, or a new page. */
const move = (source: MoveSource | null, homeText: string | null, onto: number | null = null) =>
  run(thinkingMove(
    {
      notePath: '/n.note',
      pageCount: mockNote.length,
      source,
      home: homeText === null ? null : find(homeText),
      target: onto === null ? newThinkingPage(outline(), homeText === null ? null : find(homeText), '') : pagesNow().filter(page => page.number === onto)[0],
    },
    0,
  ));

describe('thinking pages', () => {
  beforeEach(() => {
    clearCacheForTests();
    mockFail = null;
    mockLinkFate = 'kept';
    mockNote = [[], []];
    mockAdd(0, textbox('# The first steps', 100));
    mockAdd(0, textbox('A will grows.', 200));
    mockAdd(1, textbox('Later on.', 100, formatBlockTag({v: 1, id: 'later', st: 1} as never)));
    mockSteps.length = 0;
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('makes a page from a comment: page, text, link, and only then the comment goes', async () => {
    const result = await move(comment, '# The first steps');
    expect(result).toEqual({message: expect.stringContaining('T1 · The first steps is on page 3.'), problem: false});
    expect(mockSteps).toEqual(['pages 2+1', 'text 2', 'link 2', 'erase c1']);
    expect(texts(2)).toEqual(['T1 · The first steps', 'What is responsibility?']);
    expect(links(2)).toEqual(['The first steps · p. 1']);
    expect(parseBlockTag(mockNote[2][0].userData)).toMatchObject({k: 'a', t: 1});
    expect(parseBlockTag(mockNote[2][1].userData)).toMatchObject({c: 1});
    const [page] = pagesNow();
    expect(page).toMatchObject({number: 1, page: 2, lastPage: 2, archived: false, sections: [{title: 'The first steps', page: 0}]});
    // The link stands between the title and the text.
    const [title, text] = mockNote[2];
    const link = mockNote[2].find(item => item.link) as FakeElement;
    expect(link.link.Y).toBeGreaterThan(title.textBox.textRect.bottom);
    expect(text.textBox.textRect.top).toBeGreaterThan(link.link.Y + link.link.height);
  });

  it('makes an empty page for a section, and links another one to it once', async () => {
    expect((await move(null, '# The first steps')).message).toBe('T1 · The first steps is on page 3.');
    expect(texts(2)).toEqual(['T1 · The first steps']);
    const link = () =>
      run(thinkingLink({notePath: '/n.note', pageCount: 3, source: null, home: find('Later on.'), target: pagesNow()[0]}));
    expect(await link()).toEqual({message: '“Later on.” is linked on T1 · The first steps.', problem: false});
    await link();
    expect(links(2)).toEqual(['The first steps · p. 1', 'Later on. · p. 2']);
  });

  it('moves a paragraph with its tag, written before it is removed', async () => {
    const home = homeOf(outline(), find('Later on.'), true) as OutlineBlock;
    expect(home.text).toBe('# The first steps');
    await move({kind: 'paragraph', block: find('Later on.')}, home.text);
    expect(mockSteps).toEqual(['pages 2+1', 'text 2', 'delete 1', 'link 2']);
    expect(texts(1)).toEqual([]);
    expect(texts(2)).toEqual(['T1 · The first steps', 'Later on.']);
    expect(parseBlockTag(mockNote[2][1].userData)?.id).toBe('later');
    expect(mockNote[2][1].textBox.fontPath).toBe('/f.ttf');
  });

  it('puts the next text below on a page with only textboxes, and after a page with handwriting', async () => {
    await move(comment, '# The first steps');
    mockSteps.length = 0;
    expect(await checkThinkingPlace('/n.note', comment, pagesNow()[0])).toHaveProperty('top');
    await move(comment, '# The first steps', 1);
    expect(mockSteps).toEqual(['text 2', 'erase c1']);
    expect(texts(2)).toHaveLength(3);
    // The second one is an ordinary paragraph there.
    expect(mockNote[2][4].userData).toBeNull();

    mockAdd(2, stroke(900));
    expect(await checkThinkingPlace('/n.note', comment, pagesNow()[0])).toEqual({newPage: 'content'});
    mockNote.push([]);
    mockAdd(3, textbox('T2 · Scraps', 100, formatBlockTag({v: 1, id: 't2', k: 'a', t: 2})));
    await move(comment, '# The first steps', 1);
    expect(texts(3)).toEqual(['What is responsibility?']);
    expect(texts(4)).toEqual(['T2 · Scraps']);
    expect(pagesNow().map(page => [page.page, page.lastPage])).toEqual([[2, 3], [4, 4]]);
    expect(links(2)).toHaveLength(1);
  });

  it('keeps the comment when the text could not be written, and says so when it exists twice', async () => {
    mockFail = 'text';
    await expect(move(comment, '# The first steps')).rejects.toThrow('NOTE said no.');
    expect(mockSteps).not.toContain('erase c1');
    // The page added for it is gone again.
    expect(mockNote).toHaveLength(2);
    mockFail = 'erase';
    const result = await move(comment, '# The first steps');
    expect(result.problem).toBe(true);
    expect(result.message).toContain('so the text exists twice');
  });

  it('moves the text also when no link fits, and says so', async () => {
    await move(comment, '# The first steps');
    for (let index = 0; index < 8; index++) {
      mockAdd(2, stroke(176 + index * 24));
      mockAdd(2, {...stroke(176 + index * 24), recognizeResult: {up_left_point_x: 700, up_left_point_y: 176 + index * 24, key_point_x: 0, key_point_y: 0, down_right_point_x: 900, down_right_point_y: 200 + index * 24}});
    }
    const result = await run(thinkingLink({notePath: '/n.note', pageCount: 3, source: null, home: find('Later on.'), target: pagesNow()[0]}));
    expect(result).toEqual({message: expect.stringContaining('No room for another link'), problem: true});
  });

  it('says what became of a link that NOTE refused, dropped or stripped of its tag', async () => {
    mockFail = 'link';
    expect((await move(null, '# The first steps')).message).toContain('The link to “The first steps” could not be written: NOTE said no.');
    mockFail = null;
    const link = () =>
      run(thinkingLink({notePath: '/n.note', pageCount: 3, source: null, home: find('Later on.'), target: pagesNow()[0]}));
    mockLinkFate = 'dropped';
    expect(await link()).toEqual({message: expect.stringContaining('NOTE did not keep the link.'), problem: true});
    mockLinkFate = 'untagged';
    expect(await link()).toEqual({message: expect.stringContaining('without the tag'), problem: true});
  });

  it('refuses when pages came or went since the note was read', async () => {
    await expect(
      run(thinkingMove({notePath: '/n.note', pageCount: 9, source: comment, home: null, target: {number: 1, name: 'T1 · X'}}, 0)),
    ).rejects.toThrow('Pages were added or removed');
    expect(mockSteps).toEqual([]);
  });

  it('puts links right after pages moved or a title changed, and leaves the others', async () => {
    await move(comment, '# The first steps');
    expect(await syncLinks('/n.note')).toBe(0);
    mockNote.unshift([]);
    mockNote[1][0].textBox.textContentFull = '# First steps, again';
    expect(await syncLinks('/n.note')).toBe(1);
    expect(links(3)).toEqual(['First steps, again · p. 2']);
    expect(await syncLinks('/n.note')).toBe(0);
    // Its section is gone: the link stays as it was, and the page names it.
    mockNote[1] = [];
    expect(await syncLinks('/n.note')).toBe(0);
    expect(pagesNow()[0].sections).toEqual([{to: expect.any(String), title: 'First steps, again', page: null}]);
  });
});
