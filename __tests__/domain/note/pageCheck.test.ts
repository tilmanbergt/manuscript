import {penEditUserData} from '../../../src/domain/penEditTags';
import {ELEMENT_TYPE_STROKE, TEXT_TYPE_NORMAL} from '../../../src/domain/textboxModel';

import {noteElement, type ReadElement} from '../../../src/domain/note/model';
import {checkPages, looseHandwriting, type PlanContext} from '../../../src/domain/note/plans/pageCheck';

const textbox = (numInPage: number) => ({
  type: TEXT_TYPE_NORMAL,
  layerNum: 0,
  numInPage,
  uuid: `t${numInPage}`,
  textBox: {textContentFull: 'Text', textRect: {left: 0, top: 0, right: 100, bottom: 20}},
});
const stroke = {type: ELEMENT_TYPE_STROKE, layerNum: 0, numInPage: 9, uuid: 's'};

const context = (pages: unknown[][], review: PlanContext['review']) =>
  ({pages: new Map(pages.map((elements, page) => [page, elements.map(element => noteElement(element as ReadElement))])), review} as unknown as PlanContext);

describe('checkPages', () => {
  it('lists unread pages without asking more of them, and edits waiting on the others', () => {
    const asked: number[] = [];
    const result = checkPages(context([[], [textbox(1)]], {unread: [0], pendingByPage: new Map([[1, 2]])}), [0, 1], page => {
      asked.push(page);
      return null;
    });
    expect(asked).toEqual([1]);
    expect(result.blockers.map(blocker => [blocker.page, blocker.kind])).toEqual([
      [0, 'unread'],
      [1, 'edits'],
    ]);
  });

  it("adds the planner's blocker for a page", () => {
    const pages = context([[textbox(1), stroke], [textbox(1)]], {unread: [], pendingByPage: new Map()});
    const result = checkPages(pages, [0, 1], (page, elements) =>
      looseHandwriting(elements).inTheWay ? {page, kind: 'handwriting', reason: 'in the way'} : null,
    );
    expect(result).toEqual({blockers: [{page: 0, kind: 'handwriting', reason: 'in the way'}], takeover: 0});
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
