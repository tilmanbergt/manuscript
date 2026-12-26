import {boundsOfPoints} from '../../src/domain/geometry';
import {
  activePenEditsOnPage,
  parsePenEditIndex,
  penEditText,
  serializePenEditIndex,
  takenStrikeRects,
  updatePenEdit,
  upsertPenEdit,
  WAITING_RECOGNITION,
  type PenEditEntry,
} from '../../src/domain/penEditModel';
import {
  badgeNumberRect,
  circlePolygon,
  isPenEditDecoration,
  isPenEditElement,
  looksLikePenEditNumber,
  handwritingBounds,
  ringBeside,
  newPenEditId,
  nextPenEditNumber,
  parsePenEditUserData,
  penEditUserData,
  snippetBadgePolygon,
  snippetBadgeRect,
} from '../../src/domain/penEditTags';
import {matchByRects, rectShift, rectsMatch} from '../../src/domain/penEditMatching';
import {normalizeRecognizedText, spaceAfterPunctuation} from '../../src/domain/penEditText';
import {isNormalTextElement} from '../../src/domain/textboxEditPlan';
import type {PageElementData} from '../../src/domain/textboxModel';
import {isReplaceLoopRect} from '../../src/domain/marks/shapes/strike';

const ID = 'pe-20261118-145501-042';

describe('pen edit ids and userData', () => {
  it('builds an id from local time and three random digits', () => {
    expect(newPenEditId(new Date(2026, 10, 18, 14, 55, 1), () => 0.042)).toBe(ID);
  });

  it('round-trips userData for every role', () => {
    for (const role of ['snippet', 'snippetnum', 'markring', 'marknum', 'stroke', 'mark'] as const) {
      expect(parsePenEditUserData(penEditUserData(ID, role))).toEqual({id: ID, role});
    }
  });

  it('rejects foreign or broken userData', () => {
    expect(parsePenEditUserData('gtdpara:mark:m-20261005-104212-351')).toBeNull();
    expect(parsePenEditUserData(`tbh:pe:${ID}:other`)).toBeNull();
    expect(parsePenEditUserData('tbh:pe:not-an-id:snippet')).toBeNull();
    expect(parsePenEditUserData(null)).toBeNull();
    expect(isPenEditElement({userData: penEditUserData(ID, 'snippet')})).toBe(true);
    expect(isPenEditElement({userData: ''})).toBe(false);
    expect(isPenEditDecoration({userData: penEditUserData(ID, 'markring')})).toBe(true);
    expect(isPenEditDecoration({userData: penEditUserData(ID, 'stroke')})).toBe(false);
  });
});

describe('pen edit numbers and icon', () => {
  it('counts on from the highest number in use', () => {
    expect(nextPenEditNumber([])).toBe(1);
    expect(nextPenEditNumber([1, 4, 2])).toBe(5);
  });

  it('recognizes a number textbox by its look', () => {
    expect(looksLikePenEditNumber('3', 20)).toBe(true);
    expect(looksLikePenEditNumber(' 12 ', 24)).toBe(true);
    expect(looksLikePenEditNumber('3', 36)).toBe(false);
    expect(looksLikePenEditNumber('123', 20)).toBe(false);
    expect(looksLikePenEditNumber('3.', 20)).toBe(false);
  });

  it('places the sign by the handwriting, not by the lasso\'s rect (number circles §10)', () => {
    // Device page 5, "not": strokes from x 1222, the lasso's rect from 1175.
    const strokes = [
      {left: 1222, top: 95, right: 1246, bottom: 124},
      {left: 1256, top: 102, right: 1272, bottom: 124},
      {left: 1284, top: 80, right: 1303, bottom: 121},
      {left: 0, top: 0, right: 0, bottom: 0},
    ];
    const bounds = handwritingBounds(strokes, {left: 1175, top: 70, right: 1320, bottom: 130});
    expect(bounds).toEqual({left: 1222, top: 80, right: 1303, bottom: 124});
    expect(snippetBadgeRect(bounds).right).toBe(1214);
    expect(handwritingBounds([], {left: 1, top: 2, right: 3, bottom: 4})).toEqual({left: 1, top: 2, right: 3, bottom: 4});
  });

  it('puts the snippet badge left of the snippet, centred on its height', () => {
    expect(snippetBadgeRect({left: 400, top: 770, right: 650, bottom: 860})).toEqual({left: 352, top: 795, right: 392, bottom: 835});
  });

  it('puts the badge inside the lasso when there is no room on the left', () => {
    expect(snippetBadgeRect({left: 30, top: 200, right: 400, bottom: 300})).toEqual({left: 34, top: 204, right: 74, bottom: 244});
    expect(snippetBadgeRect({left: 0, top: 0, right: 20, bottom: 10})).toEqual({left: 4, top: 0, right: 14, bottom: 10});
  });

  it('closes the badge outlines and keeps them in their box', () => {
    const box = {left: 0, top: 0, right: 48, bottom: 48};
    for (const points of [circlePolygon(box), snippetBadgePolygon(box)]) {
      expect(points[0]).toEqual(points[points.length - 1]);
      expect(boundsOfPoints(points)).toEqual(box);
    }
  });

  it('puts a ring beside a mark: centre at the given height, just right of it, mirrored at the page edge', () => {
    expect(ringBeside({centerY: 200, left: 460, right: 475}, 32, 1404)).toEqual({left: 479, top: 184, right: 511, bottom: 216});
    expect(ringBeside({centerY: 200, left: 1380, right: 1395}, 32, 1404)).toEqual({left: 1344, top: 184, right: 1376, bottom: 216});
    expect(ringBeside({centerY: 10, left: 100, right: 110}, 32, 1404).top).toBe(0);
  });

  it('centres the digits, allowing for where NOTE draws a textbox\'s text', () => {
    const badge = {left: 995, top: 111, right: 1027, bottom: 143};
    expect(badgeNumberRect(badge, 6)).toMatchObject({left: 997, top: 115});
    expect(badgeNumberRect(badge, 12).left).toBe(991);
  });
});

describe('isNormalTextElement skips pen-edit numbers', () => {
  const textbox = (text: string, fontSize: number, userData?: string): PageElementData => ({
    uuid: 'u',
    type: 500,
    layerNum: 0,
    numInPage: 1,
    textBox: {
      fontSize,
      fontPath: null,
      textContentFull: text,
      textRect: {left: 0, top: 0, right: 40, bottom: 30},
      textAlign: 0,
      textBold: 0,
      textItalics: 0,
      textFrameWidthType: 0,
      textFrameStyle: 0,
      textEditable: 0,
    },
    title: null,
    link: null,
    picture: null,
    geometry: null,
    userData,
  });

  it('by userData and by look', () => {
    expect(isNormalTextElement(textbox('3', 20, penEditUserData(ID, 'marknum')))).toBe(false);
    expect(isNormalTextElement(textbox('3', 20))).toBe(false);
    expect(isNormalTextElement(textbox('3', 36))).toBe(true);
    expect(isNormalTextElement(textbox('A sentence.', 20))).toBe(true);
  });
});

const entry = (overrides: Partial<PenEditEntry> = {}): PenEditEntry => ({
  id: ID,
  kind: 'replacement',
  notePath: '/storage/emulated/0/Note/a.note',
  page: 2,
  number: 1,
  createdAt: '2026-11-18T13:55:01.000Z',
  rect: {left: 1, top: 2, right: 3, bottom: 4},
  strokeRects: [{left: 1, top: 2, right: 3, bottom: 4}],
  iconRect: {left: 1, top: 2, right: 49, bottom: 50},
  strokesTagged: true,
  mark: {kind: 'replace', strikeRect: {left: 10, top: 20, right: 200, bottom: 30}, modifierRects: []},
  hasPicture: true,
  recognition: WAITING_RECOGNITION,
  correctedText: null,
  state: 'active',
  doneAt: null,
  awaitingMark: null,
  edges: null,
  ...overrides,
});

describe('pen edit index', () => {
  it('round-trips', () => {
    const index = upsertPenEdit({version: 1, entries: []}, entry());
    expect(parsePenEditIndex(serializePenEditIndex(index))).toEqual({index, broken: false, dropped: 0});
  });

  it('keeps when an entry was applied or dropped', () => {
    const index = upsertPenEdit({version: 1, entries: []}, entry({state: 'applied', doneAt: '2026-11-20T10:00:00.000Z'}));
    expect(parsePenEditIndex(serializePenEditIndex(index)).index.entries[0].doneAt).toBe('2026-11-20T10:00:00.000Z');
  });

  it('treats a missing file as empty and junk as broken', () => {
    expect(parsePenEditIndex(null)).toEqual({index: {version: 1, entries: []}, broken: false, dropped: 0});
    expect(parsePenEditIndex('{nope').broken).toBe(true);
    expect(parsePenEditIndex('{"version": 99, "entries": []}').broken).toBe(true);
  });

  it('drops unreadable entries and counts them', () => {
    const json = JSON.stringify({version: 1, entries: [entry(), {id: 'x'}]});
    const parsed = parsePenEditIndex(json);
    expect(parsed.index.entries).toHaveLength(1);
    expect(parsed.dropped).toBe(1);
  });

  it('fills defaults for optional fields', () => {
    const {recognition, state, mark, ...required} = entry();
    void recognition;
    void state;
    void mark;
    const parsed = parsePenEditIndex(JSON.stringify({version: 1, entries: [required]})).index.entries[0];
    expect(parsed.recognition).toEqual(WAITING_RECOGNITION);
    expect(parsed.state).toBe('active');
    expect(parsed.mark).toBeNull();
  });

  it('upserts, updates and filters', () => {
    let index = upsertPenEdit({version: 1, entries: []}, entry());
    index = upsertPenEdit(index, entry({id: 'pe-20261118-145502-001', page: 3}));
    index = upsertPenEdit(index, entry({number: 7}));
    expect(index.entries).toHaveLength(2);
    index = updatePenEdit(index, ID, e => ({...e, state: 'applied'}));
    expect(activePenEditsOnPage(index, entry().notePath, 2)).toHaveLength(0);
    expect(activePenEditsOnPage(index, entry().notePath, 3)).toHaveLength(1);
    expect(takenStrikeRects(index, entry().notePath, 3)).toEqual([{left: 10, top: 20, right: 200, bottom: 30}]);
  });

  it('takes the correction over the recognition', () => {
    expect(penEditText(entry())).toBe('');
    expect(penEditText(entry({recognition: {status: 'done', text: 'new', error: null, ms: 1}}))).toBe('new');
    expect(penEditText(entry({recognition: {status: 'done', text: 'new', error: null, ms: 1}, correctedText: 'fixed'}))).toBe('fixed');
  });
});

describe('normalizeRecognizedText', () => {
  it('joins handwritten lines with spaces', () => {
    expect(normalizeRecognizedText('a new\nsentence  here\n')).toBe('a new sentence here');
  });

  it('joins a word split at the line end', () => {
    expect(normalizeRecognizedText('the replace-\nment text')).toBe('the replacement text');
    expect(normalizeRecognizedText('well-\nKnown')).toBe('well- Known');
  });

  it('handles empty input', () => {
    expect(normalizeRecognizedText(' \n ')).toBe('');
  });

  it('puts a space after a comma or period at a line end, whether the recognizer gives the break or not', () => {
    expect(normalizeRecognizedText('peter,who came')).toBe('peter, who came');
    expect(normalizeRecognizedText('peter,\nwho came')).toBe('peter, who came');
    expect(normalizeRecognizedText('it ended.Then we left')).toBe('it ended. Then we left');
    expect(normalizeRecognizedText('a;b c:d e!F g?h')).toBe('a; b c: d e! F g? h');
  });
});

describe('spaceAfterPunctuation', () => {
  it('leaves numbers, abbreviations, names and addresses alone', () => {
    for (const text of ['3,5 kg', '1.5', '10:30', 'U.S. Army', 'e.g. this', 'Node.js', 'example.com', 'https://x.org', 'a, b']) {
      expect(spaceAfterPunctuation(text)).toBe(text);
    }
  });

  it('separates e.g. from a capitalized word', () => {
    expect(spaceAfterPunctuation('e.g.Peter')).toBe('e.g. Peter');
  });

  it('does not split a period before a lowercase word', () => {
    expect(spaceAfterPunctuation('etc.and')).toBe('etc.and');
  });
});

describe('finding pen edits again by place', () => {
  it('matches rects within the tolerance', () => {
    expect(rectsMatch({left: 0, top: 0, right: 10, bottom: 10}, {left: 6, top: -6, right: 16, bottom: 4})).toBe(true);
    expect(rectsMatch({left: 0, top: 0, right: 10, bottom: 10}, {left: 9, top: 0, right: 19, bottom: 10})).toBe(false);
  });

  it('follows a snippet moved with its badge, each stroke once', () => {
    const shift = rectShift({left: 100, top: 100, right: 148, bottom: 148}, {left: 130, top: 400, right: 178, bottom: 448});
    expect(shift).toEqual({dx: 30, dy: 300});
    const items = [
      {key: 'a', rect: {left: 130, top: 410, right: 160, bottom: 450}},
      {key: 'b', rect: {left: 165, top: 412, right: 200, bottom: 452}},
      {key: 'far', rect: {left: 600, top: 410, right: 630, bottom: 450}},
      {key: 'none', rect: null},
    ];
    const stored = [
      {left: 100, top: 110, right: 130, bottom: 150},
      {left: 135, top: 112, right: 170, bottom: 152},
    ];
    expect(matchByRects(stored, items, shift).map(item => item.key)).toEqual(['a', 'b']);
    expect(matchByRects(stored, items).map(item => item.key)).toEqual([]);
  });
});

describe('the loop after a strike', () => {
  const strike = {left: 600, top: 808, right: 972, bottom: 820};

  it('counts a small round loop right after the strike end', () => {
    expect(isReplaceLoopRect(strike, {left: 975, top: 790, right: 1015, bottom: 832})).toBe(true);
    expect(isReplaceLoopRect(strike, {left: 955, top: 795, right: 990, bottom: 830})).toBe(true);
  });

  it('counts a loop above the line along the strike', () => {
    expect(isReplaceLoopRect(strike, {left: 760, top: 740, right: 800, bottom: 780})).toBe(true);
    expect(isReplaceLoopRect(strike, {left: 980, top: 750, right: 1020, bottom: 790})).toBe(true);
  });

  it('ignores loops elsewhere, too big, too flat or too small', () => {
    expect(isReplaceLoopRect(strike, {left: 700, top: 815, right: 740, bottom: 855})).toBe(false);
    expect(isReplaceLoopRect(strike, {left: 500, top: 740, right: 540, bottom: 780})).toBe(false);
    expect(isReplaceLoopRect(strike, {left: 760, top: 620, right: 800, bottom: 660})).toBe(false);
    expect(isReplaceLoopRect(strike, {left: 975, top: 900, right: 1015, bottom: 940})).toBe(false);
    expect(isReplaceLoopRect(strike, {left: 975, top: 760, right: 1135, bottom: 900})).toBe(false);
    expect(isReplaceLoopRect(strike, {left: 975, top: 805, right: 1035, bottom: 815})).toBe(false);
    expect(isReplaceLoopRect(strike, {left: 975, top: 810, right: 985, bottom: 818})).toBe(false);
  });
});
