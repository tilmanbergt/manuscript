// Handwriting in the panel and the larger box beside it (technical-design-large-handwriting.md §3):
// short handwriting is not offered larger; long handwriting is, by tap and while "Read as" is
// typed; the box is never above real size and closes on tap, when typing ends and on unmount.
import React from 'react';
import {Image, PixelRatio, Text} from 'react-native';
import renderer, {act, type ReactTestInstance} from 'react-test-renderer';
import {Handwriting} from '../../src/screens/manuscript/review/panel/Handwriting';
import {HandwritingZoomArea} from '../../src/ui/HandwritingZoom';
import type {PenEditView} from '../../src/domain/markerTypes';

jest.mock('sn-plugin-lib', () => ({}));
jest.mock('react-native-fs', () => ({}));
jest.mock('../../src/actions/penEditReview', () => ({loadPenEditStrokePoints: async () => [[0, 0, 600, 0, 600, 240]]}));

const mockPictures = {uri: null as string | null, underWay: false, retried: [] as string[], listeners: new Set<() => void>()};
jest.mock('../../src/actions/handwritingPicture', () => ({
  currentPictureUri: async () => mockPictures.uri,
  pictureUnderWay: () => mockPictures.underWay,
  retryPicture: (id: string) => mockPictures.retried.push(id),
  subscribePictures: (listener: () => void) => {
    mockPictures.listeners.add(listener);
    return () => mockPictures.listeners.delete(listener);
  },
}));

let pictureSize = {width: 1200, height: 480};
beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(PixelRatio, 'get').mockReturnValue(1);
  jest.spyOn(Image, 'getSize').mockImplementation((_uri, ok) => ok(pictureSize.width, pictureSize.height));
});
afterEach(() => jest.restoreAllMocks());

const view = {id: 'pe1', kind: 'replace', number: 1, pictureUri: 'file:///p.png'} as unknown as PenEditView;

function render(editing = false, show = true, shownView = view) {
  let tree!: renderer.ReactTestRenderer;
  const element = (edit: boolean, visible: boolean) => (
    <HandwritingZoomArea panelX={500} panelWidth={300}>
      {visible ? <Handwriting view={shownView} editing={edit} /> : null}
    </HandwritingZoomArea>
  );
  act(() => {
    tree = renderer.create(element(editing, show));
  });
  // The panel's width arrives with the first layout.
  const measured = tree.root.findAll(node => typeof node.props.onLayout === 'function')[0];
  act(() => measured.props.onLayout({nativeEvent: {layout: {width: 280, height: 100}}}));
  return {tree, update: (edit: boolean, visible = true) => act(() => tree.update(element(edit, visible)))};
}

const texts = (tree: renderer.ReactTestRenderer) => tree.root.findAll(node => node.type === Text).map(node => String(node.props.children));
const boxLabel = (tree: renderer.ReactTestRenderer) => texts(tree).find(text => text.startsWith('Handwriting ·'));

function press(tree: renderer.ReactTestRenderer, label: string): void {
  let node: ReactTestInstance | null = tree.root.findAll(item => item.type === Text && item.props.children === label)[0] ?? null;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  act(() => node?.props.onPress());
}

describe('Handwriting', () => {
  beforeEach(() => {
    pictureSize = {width: 1200, height: 480};
  });

  it('offers a short word nothing larger', () => {
    pictureSize = {width: 120, height: 40};
    const {tree} = render();
    expect(texts(tree)).not.toContain('Show larger');
  });

  it('opens long handwriting beside the panel, at most at real size, and closes it on tap', () => {
    const {tree} = render();
    press(tree, 'Show larger');
    // Room left of the panel: 500 - 8 - 16 = 476 dp for 1200 px: 40 %.
    expect(boxLabel(tree)).toBe('Handwriting · 40 %');
    expect(texts(tree)).toContain('Show smaller');
    press(tree, 'Tap to close');
    expect(boxLabel(tree)).toBeUndefined();
  });

  it('never shows the box above real size', () => {
    pictureSize = {width: 400, height: 600};
    const {tree} = render();
    press(tree, 'Show larger');
    expect(boxLabel(tree)).toBe('Handwriting · 100 %');
  });

  it('opens while "Read as" is typed and closes when typing ends', () => {
    const {tree, update} = render();
    update(true);
    expect(boxLabel(tree)).toBe('Handwriting · 40 %');
    update(false);
    expect(boxLabel(tree)).toBeUndefined();
  });

  it('closes its box when it goes away', () => {
    const {tree, update} = render();
    press(tree, 'Show larger');
    update(false, false);
    expect(boxLabel(tree)).toBeUndefined();
  });
});

describe('Handwriting without its picture yet', () => {
  const late = {...view, kind: 'insertion', pictureUri: null} as PenEditView;
  const settle = () => act(async () => undefined);
  const pictures = (tree: renderer.ReactTestRenderer) => tree.root.findAll(node => node.type === Image).map(node => node.props.source.uri);
  const changed = async (change: Partial<typeof mockPictures>) => {
    Object.assign(mockPictures, change);
    await act(async () => mockPictures.listeners.forEach(listener => listener()));
  };

  beforeEach(() => {
    pictureSize = {width: 1200, height: 480};
    Object.assign(mockPictures, {uri: null, underWay: true, retried: []});
    mockPictures.listeners.clear();
  });

  it('says that the picture is being prepared, and Check again answers', async () => {
    const {tree} = render(false, true, late);
    await settle();
    expect(texts(tree)).toContain('Full picture is being prepared.');
    press(tree, 'Check again');
    await settle();
    expect(texts(tree)).toContain('Full picture is still being prepared.');
    mockPictures.uri = 'file:///late.png';
    press(tree, 'Check again');
    await settle();
    expect(pictures(tree)).toEqual(['file:///late.png']);
    expect(texts(tree)).not.toContain('Check again');
  });

  it('shows a picture that is done by itself, also in the larger box', async () => {
    const {tree} = render(false, true, late);
    await settle();
    press(tree, 'Show larger');
    expect(pictures(tree)).toEqual([]);
    await changed({uri: 'file:///late.png', underWay: false});
    expect(pictures(tree)).toEqual(['file:///late.png', 'file:///late.png']);
    expect(boxLabel(tree)).toBe('Handwriting · 40 %');
  });

  it('offers Try again when there is no picture and none is being made', async () => {
    mockPictures.underWay = false;
    const {tree} = render(false, true, late);
    await settle();
    expect(texts(tree)).toContain('No full picture yet.');
    press(tree, 'Try again');
    expect(mockPictures.retried).toEqual(['pe1']);
    await changed({underWay: true});
    expect(texts(tree)).toContain('Full picture is being prepared.');
    await changed({underWay: false});
    expect(texts(tree)).toContain('The full picture could not be made.');
  });

  it('says nothing for an image, whose strokes are drawn on purpose, and leaves no listener', async () => {
    const {tree} = render(false, true, {...late, kind: 'image'} as PenEditView);
    await settle();
    expect(texts(tree)).not.toContain('Try again');
    const other = render(false, true, late);
    await settle();
    expect(mockPictures.listeners.size).toBe(1);
    act(() => other.tree.unmount());
    expect(mockPictures.listeners.size).toBe(0);
  });
});
