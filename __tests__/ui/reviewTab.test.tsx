// Renders the Review tab (src/screens/manuscript/review/ReviewTab.tsx) with the page body faked
// to draw only the panel: Drop's question stays while the review's lists are rebuilt (a
// recognition result, a background check) and drops the item as it is when confirmed; Close and
// "Note ›" wait while a text is being corrected.
import React from 'react';
import {Text} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import type {ManuscriptView} from '../../src/domain/manuscriptPages';
import ReviewTab from '../../src/screens/manuscript/review/ReviewTab';
import type {ReviewNav} from '../../src/screens/manuscript/review/useReviewNav';
import type {ManuscriptReview} from '../../src/screens/manuscript/useManuscriptReview';

jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/utils/screenRefresh', () => ({requestEinkRefresh: jest.fn()}));
jest.mock('../../src/actions/penEditReview', () => ({loadPenEditStrokePoints: async () => null}));
jest.mock('../../src/screens/manuscript/useNotes', () => ({useNotes: () => ({paragraphs: () => []})}));
jest.mock('../../src/screens/manuscript/review/PageBody', () => ({
  __esModule: true,
  default: ({renderPanel}: {renderPanel: (frame: object) => React.ReactNode}) => renderPanel({panelX: 600, panelWidth: 300}),
}));

const change = (nums: number[]) => ({id: 'op1', kind: 'delete', strokes: nums, edgeView: null});
const viewWith = (nums: number[]): ManuscriptView =>
  ({
    entries: [{key: '0:op1', page: 0, change: change(nums)}],
    toDecide: [],
    notes: [],
    plans: [],
    readyCount: 1,
    pendingCount: 0,
    fontWarning: null,
  }) as unknown as ManuscriptView;

function reviewWith(view: ManuscriptView, drop: jest.Mock): ManuscriptReview {
  return {
    note: {notePath: '/n.note', pageCount: 1, currentPage: 0},
    pages: {0: {state: 'read', preview: {penEdits: [], changes: [], toDecide: [], pageText: {textboxes: []}, base: null}}},
    placeConfirmed: () => false,
    confirmPlace: jest.fn(),
    view,
    loading: false,
    busy: false,
    saving: new Set(),
    penStates: {},
    drop,
    readPages: jest.fn(),
    recheckPage: jest.fn(),
    setSelectedPenEdit: jest.fn(),
    flushEdges: jest.fn(),
  } as unknown as ManuscriptReview;
}

const nav = {
  page: 0,
  pageCount: 1,
  subject: {kind: 'change', key: '0:op1'},
  readingFor: null,
  open: jest.fn(),
  openHit: jest.fn(),
  close: jest.fn(),
  showPage: jest.fn(),
  stepItem: jest.fn(),
  canStepItem: () => false,
} as unknown as ReviewNav;

function findPress(tree: renderer.ReactTestRenderer, label: string): ReactTestInstance | null {
  const found = tree.root.findAll(node => (node.type === Text && String(node.props.children) === label) || node.props.accessibilityLabel === label)[0];
  let node: ReactTestInstance | null = found ?? null;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  return node;
}

function draw(review: ManuscriptReview, onBlockedChange = jest.fn()) {
  const element = (next: ManuscriptReview) => (
    <ReviewTab review={next} nav={nav} onClose={jest.fn()} focusPenEditId={null} onBlockedChange={onBlockedChange}
      onPanelWidth={jest.fn()} onGoToPage={jest.fn()} outline={{load: jest.fn()} as never} thinking={{signs: () => new Map()} as never} typing={{offer: jest.fn()} as never} />
  );
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element(review));
  });
  return {tree, update: (next: ManuscriptReview) => act(() => tree.update(element(next)))};
}

describe('ReviewTab', () => {
  it("keeps Drop's question when the lists are rebuilt and drops the item as it is then", () => {
    const drop = jest.fn();
    const {tree, update} = draw(reviewWith(viewWith([3]), drop));
    act(() => findPress(tree, 'Drop…')?.props.onPress());
    expect(findPress(tree, 'Drop and erase the mark')).not.toBeNull();
    // A background check read the page again: same change, new numbers.
    update(reviewWith(viewWith([7]), drop));
    const confirm = findPress(tree, 'Drop and erase the mark');
    expect(confirm).not.toBeNull();
    act(() => confirm?.props.onPress());
    expect(drop).toHaveBeenCalledWith(0, [{markerNums: [7]}], false);
  });

  it('tells the card it is blocked while Drop asks, and "Note ›" waits', () => {
    const blocked = jest.fn();
    const {tree} = draw(reviewWith(viewWith([3]), jest.fn()), blocked);
    expect(findPress(tree, 'Open this page in the note')?.props.disabled).toBe(false);
    act(() => findPress(tree, 'Drop…')?.props.onPress());
    expect(blocked).toHaveBeenLastCalledWith(true);
    expect(findPress(tree, 'Open this page in the note')?.props.disabled).toBe(true);
  });
});
