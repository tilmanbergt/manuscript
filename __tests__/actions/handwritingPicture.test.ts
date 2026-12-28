// Pictures of tagged text cut from the page (technical-design-bracket-text.md §8): under way until
// the host queue is through, kept for the text and its copies, and cut again on Try again from
// where the handwriting is now.
import type {PenEditEntry, PenEditIndex} from '../../src/domain/penEditModel';

const mockState = {
  index: {version: 1, entries: []} as PenEditIndex,
  jobs: [] as Array<() => Promise<unknown>>,
  cuts: [] as Array<{page: number; rects: unknown[]}>,
  works: true,
  strokes: [{rect: {left: 100, top: 200, right: 150, bottom: 240}}, {rect: {left: 160, top: 190, right: 300, bottom: 230}}],
};
jest.mock('../../src/actions/hostWork', () => ({queueHostWork: (_label: string, run: () => Promise<unknown>) => mockState.jobs.push(run)}));
jest.mock('../../src/actions/penEditReview', () => ({resolvePenEdit: () => ({strokes: mockState.strokes})}));
jest.mock('../../src/supernote/elementRect', () => ({elementRect: (element: {rect: unknown}) => element.rect}));
jest.mock('../../src/supernote/noteElements', () => ({readPageElements: async () => []}));
jest.mock('../../src/supernote/sdkElements', () => ({recycleElements: async () => undefined}));
jest.mock('../../src/supernote/notePicture', () => ({
  cutNotePictures: async (_note: string, page: number, _png: string, cuts: Array<{rect: unknown; target: string}>) => {
    mockState.cuts.push({page, rects: cuts.map(cut => cut.rect)});
    return mockState.works ? {written: cuts.map(cut => cut.target), error: null} : {written: [], error: 'refused'};
  },
}));
jest.mock('../../src/storage/penEditStore', () => ({
  readPenEditIndex: async () => ({index: mockState.index, warning: null}),
  changePenEditIndex: async (change: (index: PenEditIndex) => PenEditIndex) => {
    mockState.index = change(mockState.index);
    return mockState.index;
  },
  penEditPicturePath: async (id: string) => `/pen/${id}.png`,
  penEditPictureUri: async (id: string) => `file:///pen/${id}.png`,
  temporaryPicturePath: async () => '/tmp/page.png',
}));

import {currentPictureUri, pictureUnderWay, queuePictures, retryPicture, subscribePictures} from '../../src/actions/handwritingPicture';

const entry = (id: string) => ({id, kind: 'insertion', notePath: '/a.note', page: 4, hasPicture: false}) as unknown as PenEditEntry;
const runJobs = async () => {
  for (const job of mockState.jobs.splice(0)) {
    await job();
  }
};

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  Object.assign(mockState, {index: {version: 1, entries: [entry('pe1'), entry('pe2')]}, jobs: [], cuts: [], works: true});
});
afterEach(() => jest.restoreAllMocks());

describe('handwriting pictures', () => {
  it('is under way until its job is done, then the text has its picture', async () => {
    const heard: boolean[] = [];
    const stop = subscribePictures(() => heard.push(pictureUnderWay('pe1')));
    queuePictures('/a.note', 4, [{id: 'pe1', rect: {left: 20, top: 30, right: 40, bottom: 50}}]);
    expect(pictureUnderWay('pe1')).toBe(true);
    expect(await currentPictureUri('pe1')).toBeNull();
    await runJobs();
    stop();
    expect(heard).toEqual([true, false]);
    expect(await currentPictureUri('pe1')).toBe('file:///pen/pe1.png');
    expect(await currentPictureUri('pe2')).toBeNull();
    expect(mockState.cuts).toEqual([{page: 4, rects: [{left: 8, top: 18, right: 52, bottom: 62}]}]);
  });

  it('is no longer under way when it could not be made; Try again cuts where the strokes are now', async () => {
    mockState.works = false;
    queuePictures('/a.note', 4, [{id: 'pe1', rect: {left: 20, top: 30, right: 40, bottom: 50}}]);
    await runJobs();
    expect(pictureUnderWay('pe1')).toBe(false);
    expect(await currentPictureUri('pe1')).toBeNull();

    mockState.works = true;
    retryPicture('pe1');
    retryPicture('pe1');
    expect(mockState.jobs).toHaveLength(1);
    await runJobs();
    expect(mockState.cuts[1]).toEqual({page: 4, rects: [{left: 88, top: 178, right: 312, bottom: 252}]});
    expect(await currentPictureUri('pe1')).toBe('file:///pen/pe1.png');
  });

  it('gives up quietly when the text is gone', async () => {
    retryPicture('gone');
    await runJobs();
    expect(pictureUnderWay('gone')).toBe(false);
    expect(mockState.cuts).toEqual([]);
  });
});
