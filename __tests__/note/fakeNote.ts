/**
 * NOTE and the plugin's files kept in memory, behind the SDK (`sn-plugin-lib`) and
 * `react-native-fs`: the note model's safety net (technical-design-note-model.md §13.1). It behaves
 * as the device does (docs/dev/supernote-host-facts.md §3): every read gives new uuids, inserting
 * and deleting renumber the page, pages shift, a copy keeps its `userData`. It can refuse the n-th
 * changing call, accept one and do nothing, or save with `result: false`.
 *
 * A test puts it in place with
 *   jest.mock('sn-plugin-lib', () => require('./fakeNote').fakeSdk);
 *   jest.mock('react-native-fs', () => require('./fakeNote').fakeFs);
 */
import {noteElement, type ReadElement} from '../../src/domain/note/model';

export type FakeElement = Record<string, any>;

export const NOTE_PATH = '/storage/emulated/0/Note/Test.note';
export const PLUGIN_DIR = '/plugin';
export const PAGE_SIZE = {width: 1404, height: 1872};

export const state = {
  pages: [] as FakeElement[][],
  files: new Map<string, string>(),
  /** Every call that reads or changes the note, in order ("getElements 2"). */
  calls: [] as string[],
  /** Changing calls so far; the one numbered `failAt` (from 1) is refused or ignored. */
  changes: 0,
  failAt: null as number | null,
  failure: 'refuse' as 'refuse' | 'ignore',
  /** A refusal says that NOTE is busy. */
  busy: false,
  /** While set, NOTE doesn't answer a changing call before this is done. */
  gate: null as null | Promise<void>,
  /**
   * How long a page just written is still read as it was: this many readings, or until the note is saved. NOTE
   * does so for the page open in it.
   */
  late: 0 as number | 'save',
  /** The pages read as they were, and how often still. */
  old: new Map<number, {elements: FakeElement[]; readings: number}>(),
  /** Runs right before a page is read, for a change from outside. */
  onRead: null as null | ((page: number) => void),
};

let uuid = 0;
let created = 0;

const ok = (result: unknown) => ({success: true, result});
const no = (message = 'NOTE said no.') => ({success: false, error: {code: 105, message}});
const plain = (element: FakeElement): FakeElement => JSON.parse(JSON.stringify(element));

/** Inserting and deleting give the page's elements new numbers: the newest first, so no old one holds. */
function renumber(page: number, newest: FakeElement[] = []): void {
  const rest = state.pages[page].filter(element => !newest.includes(element));
  state.pages[page] = [...newest, ...rest];
  state.pages[page].forEach((element, index) => {
    element.numInPage = index + 1;
  });
}

/** Counts a changing call; an answer when this one is refused or ignored. */
function change(call: string, ignored: unknown = true): unknown | null {
  state.calls.push(call);
  state.changes += 1;
  const [, page] = call.match(/^(?:insert|modify|delete) (\d+)$/) ?? [];
  if (page && state.late && !state.old.has(Number(page))) {
    state.old.set(Number(page), {elements: state.pages[Number(page)].map(plain), readings: state.late === 'save' ? Infinity : state.late});
  }
  if (state.failAt === state.changes) {
    return state.failure === 'refuse' ? no(state.busy ? '105: busy' : undefined) : ok(ignored);
  }
  return null;
}

const strip = ({uuid: _uuid, recycle: _recycle, pageNum: _page, ...rest}: FakeElement) => plain(rest);

const PluginFileAPI = {
  getNoteTotalPageNum: async () => ok(state.pages.length),
  getPageSize: async () => ok(PAGE_SIZE),
  getElements: async (page: number) => {
    state.calls.push(`getElements ${page}`);
    state.onRead?.(page);
    if (!state.pages[page]) {
      return no(`There is no page ${page}.`);
    }
    const old = state.old.get(page);
    if (old && --old.readings <= 0) {
      state.old.delete(page);
    }
    return ok(
      (old?.elements ?? state.pages[page]).map(element => ({...plain(element), uuid: `u${++uuid}`, pageNum: page, recycle: async () => undefined})),
    );
  },
  getTitles: async (_note: string, [page]: number[]) => {
    state.calls.push(`getTitles ${page}`);
    return ok(state.pages[page].filter(element => element.type === 100).map(element => plain(element.title)));
  },
  modifyElements: async (_note: string, page: number, elements: FakeElement[]) => {
    const failed = change(`modify ${page}`);
    if (failed) {
      return failed;
    }
    elements.forEach(element => {
      state.pages[page] = state.pages[page].map(item => (item.numInPage === element.numInPage ? strip(element) : item));
    });
    return ok(true);
  },
  deleteElements: async (_note: string, page: number, nums: number[]) => {
    const failed = change(`delete ${page}`);
    if (failed) {
      return failed;
    }
    state.pages[page] = state.pages[page].filter(element => !nums.includes(element.numInPage));
    renumber(page);
    return ok(true);
  },
  insertElements: async (_note: string, page: number, elements: FakeElement[]) => {
    const failed = change(`insert ${page}`);
    if (failed) {
      return failed;
    }
    const added = elements.map(strip);
    state.pages[page].push(...added);
    renumber(page, added);
    return ok(true);
  },
  insertNotePage: async ({page}: {page: number}) => {
    const failed = change(`insertPage ${page}`);
    if (failed) {
      return failed;
    }
    state.pages.splice(page, 0, []);
    return ok(true);
  },
  removeNotePage: async (_note: string, page: number) => {
    const failed = change(`removePage ${page}`);
    if (failed) {
      return failed;
    }
    state.pages.splice(page, 1);
    return ok(true);
  },
};

const PluginCommAPI = {
  getCurrentFilePath: async () => ok(NOTE_PATH),
  getCurrentPageNum: async () => ok(0),
  jumpToPage: async () => ok(true),
  createElement: async (type: number) => ok({type, uuid: `c${++created}`, layerNum: 0}),
  recycleElement: () => undefined,
};

const PluginNoteAPI = {
  saveCurrentNote: async () => {
    state.calls.push('save');
    if (state.late === 'save') {
      state.old.clear();
    }
    return ok(true);
  },
};

/** The changing calls answer when the gate is open. */
for (const [api, names] of [
  [PluginFileAPI, ['modifyElements', 'deleteElements', 'insertElements', 'insertNotePage', 'removeNotePage']],
  [PluginNoteAPI, ['saveCurrentNote']],
] as Array<[Record<string, (...args: unknown[]) => Promise<unknown>>, string[]]>) {
  names.forEach(name => {
    const call = api[name];
    api[name] = async (...args) => {
      await state.gate;
      return call(...args);
    };
  });
}

export const fakeSdk = {
  PluginFileAPI,
  PluginCommAPI,
  PluginNoteAPI,
  PluginManager: {
    getPluginDirPath: async () => PLUGIN_DIR,
    registerEventListener: () => ({remove: () => undefined}),
    registerPluginLifeListener: () => ({remove: () => undefined}),
  },
  FileUtils: {
    copyFile: async (from: string, to: string) => {
      state.files.set(to, state.files.get(from) ?? '');
      return true;
    },
    getExportPath: async () => '/storage/emulated/0/EXPORT',
    makeDir: async () => true,
  },
  TextBox: class {},
  Element: {},
};

export const fakeFs = {
  __esModule: true,
  default: {
    DocumentDirectoryPath: PLUGIN_DIR,
    exists: async (path: string) => state.files.has(path) || [...state.files.keys()].some(file => file.startsWith(`${path}/`)),
    mkdir: async () => undefined,
    readFile: async (path: string) => {
      const text = state.files.get(path);
      if (text === undefined) {
        throw new Error(`ENOENT: ${path}`);
      }
      return text;
    },
    writeFile: async (path: string, text: string) => {
      state.files.set(path, text);
    },
    moveFile: async (from: string, to: string) => {
      state.files.set(to, state.files.get(from) ?? '');
      state.files.delete(from);
    },
    unlink: async (path: string) => {
      state.files.delete(path);
    },
    readDir: async (dir: string) =>
      [...state.files.keys()]
        .filter(path => path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes('/'))
        .map(path => ({name: path.slice(dir.length + 1), path, isFile: () => true, isDirectory: () => false, size: 1, mtime: new Date()})),
    stat: async (path: string) => ({path, size: (state.files.get(path) ?? '').length, mtime: new Date(), isFile: () => true}),
  },
};

// ---- Building a note -------------------------------------------------------------------------

type BoxOptions = {tag?: string | null; height?: number; bold?: number; size?: number; font?: string | null; left?: number; layer?: number};

export const box = (text: string, top: number, {tag = null, height = 60, bold = 0, size = 36, font = '/f.ttf', left = 100, layer = 0}: BoxOptions = {}): FakeElement => ({
  type: 500,
  layerNum: layer,
  userData: tag,
  textBox: {
    textContentFull: text,
    textRect: {left, top, right: 1300, bottom: top + height},
    fontSize: size,
    fontPath: font,
    textAlign: 0,
    textBold: bold,
    textItalics: 0,
    textFrameWidthType: 0,
    textFrameStyle: 0,
    textEditable: 0,
  },
});

export const title = (over: FakeElement, tag: string | null = null, style = 1): FakeElement => {
  const {left, top, right, bottom} = over.textBox.textRect;
  // The recognizer's rectangle says nothing about a title's place.
  return {type: 100, layerNum: 0, userData: tag, title: {X: left, Y: top, width: right - left, height: bottom - top, style}, recognizeResult: recognized(0, 0, 1404, 1872)};
};

export const link = (text: string, top: number, destPage: number, tag: string | null): FakeElement => ({
  type: 600,
  layerNum: 0,
  userData: tag,
  link: {X: 100, Y: top, width: 500, height: 40, destPage, showText: text, fullText: text},
});

const recognized = (left: number, top: number, right: number, bottom: number) => ({
  predict_name: 'others',
  up_left_point_x: left,
  up_left_point_y: top,
  key_point_x: left,
  key_point_y: top,
  down_right_point_x: right,
  down_right_point_y: bottom,
});

export const stroke = (left: number, top: number, width = 200, height = 60, tag: string | null = null): FakeElement => ({
  type: 0,
  layerNum: 0,
  userData: tag,
  recognizeResult: recognized(left, top, left + width, top + height),
});

/** Puts a note in place and forgets calls and failures. */
export function setNote(pages: FakeElement[][], files: Record<string, string> = {}): void {
  state.pages = pages.map(elements => elements.map((element, index) => ({...plain(element), numInPage: index + 1})));
  state.files = new Map(Object.entries(files));
  state.calls = [];
  state.changes = 0;
  state.failAt = null;
  state.busy = false;
  state.failure = 'refuse';
  state.onRead = null;
  state.late = 0;
  state.old.clear();
  state.gate = null;
}

// ---- What a note holds, for comparing ----------------------------------------------------------

/** Ids a test gave ("x-…") stay; ids the plugin made are only "new". */
export function tagText(userData: unknown): string {
  if (typeof userData !== 'string' || userData === '') {
    return '';
  }
  return userData.replace(/"id":"(?!x-)[^"]+"/, '"id":"new"').replace(/"to":"(?!x-)[^"]+"/, '"to":"new"');
}

const place = ({left, top, right, bottom}: Record<string, number>) => [left, top, right, bottom].map(Math.round).join(',');

function shown(element: FakeElement): string {
  const tag = tagText(element.userData);
  const end = tag ? ` ${tag}` : '';
  if (element.type === 500) {
    const {textContentFull, textRect, fontSize, textBold, fontPath, textItalics, textFrameStyle} = element.textBox;
    const style = [fontSize, textBold ? 'bold' : '', textItalics ? 'italic' : '', textFrameStyle ? 'framed' : '', fontPath ?? 'system'].filter(Boolean).join(' ');
    return `text  [${place(textRect)}] ${JSON.stringify(textContentFull)} (${style})${end}`;
  }
  const frame = element.title ?? element.link;
  if (frame) {
    const at = place({left: frame.X, top: frame.Y, right: frame.X + frame.width, bottom: frame.Y + frame.height});
    return element.title ? `title [${at}] style ${frame.style}${end}` : `link  [${at}] ${JSON.stringify(frame.showText)} to page ${frame.destPage + 1}${end}`;
  }
  const {up_left_point_x: left, up_left_point_y: top, down_right_point_x: right, down_right_point_y: bottom} = element.recognizeResult;
  return `ink   [${place({left, top, right, bottom})}]${end}`;
}

/** The note page by page, without numbers and uuids, in an order that doesn't depend on them. */
export function noteNow(): string[] {
  return state.pages.flatMap((elements, page) => [`--- page ${page + 1}`, ...elements.map(shown).sort()]);
}

/** The note as the plugin's model should hold it. */
export const noteInMemory = () => state.pages.map(elements => elements.map(element => noteElement(element as ReadElement)));

/** Every text on the note, in no order: for "no text is lost". */
export const textsNow = (): string[] =>
  state.pages.flatMap(elements => elements.filter(element => element.type === 500).map(element => element.textBox.textContentFull as string));

export const readsNow = (): number => state.calls.filter(call => call.startsWith('get')).length;
