import {penEditUserData} from '../../../src/domain/penEditTags';
import {ELEMENT_TYPE_STROKE, TEXT_TYPE_NORMAL} from '../../../src/domain/textboxModel';

import {noteElement, type ReadElement} from '../../../src/domain/note/model';
import {checkPages, looseHandwriting, withReview, type PlanContext, type RebuildBlocker} from '../../../src/domain/note/plans/pageCheck';

const textbox = (numInPage: number) => ({
  type: TEXT_TYPE_NORMAL,
  layerNum: 0,
  numInPage,
  uuid: `t${numInPage}`,
  textBox: {textContentFull: 'Text', textRect: {left: 0, top: 0, right: 100, bottom: 20}},
});
const stroke = {type: ELEMENT_TYPE_STROKE, layerNum: 0, numInPage: 9, uuid: 's'};

const context = (pages: unknown[][]) =>
  ({pages: new Map(pages.map((elements, page) => [page, elements.map(element => noteElement(element as ReadElement))]))} as unknown as PlanContext);

it("checkPages lists the planner's blocker for a page", () => {
  const result = checkPages(context([[textbox(1), stroke], [textbox(1)]]), [0, 1], (page, elements) =>
    looseHandwriting(elements).inTheWay ? {page, kind: 'handwriting', reason: 'in the way'} : null,
  );
  expect(result).toEqual({blockers: [{page: 0, kind: 'handwriting', reason: 'in the way'}], takeover: 0});
});

describe('withReview', () => {
  const ink = (page: number) => ({page, kind: 'handwriting' as const, reason: 'in the way'});
  const kinds = (blockers: RebuildBlocker[]) => blockers.map(blocker => [blocker.page, blocker.kind]);

  it('puts edits waiting before what else is in the way, and an unread page instead of it', () => {
    const plan = {page: 3, kind: 'plan' as const, reason: 'not like this'};
    const check = {pages: [0, 1, 2], blockers: [ink(0), ink(1), plan]};
    const known = {unread: [0, 5], pendingByPage: new Map([[1, 2], [4, 1]])};
    expect(kinds(withReview(check, known).blockers)).toEqual([
      [3, 'plan'],
      [0, 'unread'],
      [1, 'edits'],
      [1, 'handwriting'],
    ]);
  });

  it('leaves a check alone when the Review has nothing on its pages', () => {
    const check = {pages: [0], blockers: [ink(0)]};
    expect(withReview(check, {unread: [], pendingByPage: new Map([[0, 0]])})).toEqual(check);
  });
});

describe('looseHandwriting', () => {
  const dot = (numInPage: number, userData?: string) => ({
    ...stroke,
    numInPage,
    userData,
    recognizeResult: {up_left_point_x: 600, up_left_point_y: 900, down_right_point_x: 612, down_right_point_y: 910},
  });
  const loose = (...elements: unknown[]) => looseHandwriting(elements.map(element => noteElement(element as ReadElement)));

  it('leaves a small stray mark out, counted; anything else is in the way (#112)', () => {
    expect(loose(textbox(1))).toEqual({inTheWay: false, stray: 0});
    expect(loose(textbox(1), dot(2))).toEqual({inTheWay: false, stray: 1});
    // A stroke whose place is unknown, a picture or shape of any size, a tagged stroke.
    expect(loose(dot(2), stroke)).toEqual({inTheWay: true, stray: 1});
    expect(loose({...dot(3), type: 200})).toEqual({inTheWay: true, stray: 0});
    expect(loose({...dot(3), type: 700})).toEqual({inTheWay: true, stray: 0});
    expect(loose(dot(4, penEditUserData('pe-20261214-100000-001', 'stroke')))).toEqual({inTheWay: true, stray: 0});
  });
});
