import {asideDividerTag, dividerTag, formatBlockTag, headingTitleTag, linkTag, thinkingTitleTag, type BlockTag} from '../../src/domain/blockTag';
import {fingerprint} from '../../src/domain/fingerprint';
import {newNoteLinks, noteKey, serializeNoteLinks, withSources} from '../../src/domain/noteLinks';
import {parseSourceBlocks} from '../../src/domain/sourceBlocks';
import {serializeSourceRecord} from '../../src/domain/sourceRecord';
import {box, link, NOTE_PATH, PLUGIN_DIR, stroke, title, type FakeElement} from './fakeNote';

/** The example notes the recordings run on (technical-design-note-model.md §13.2). All text is made up. */

const NOW = new Date(0);
export const tag = (id: string, more: Partial<BlockTag> = {}) => formatBlockTag({v: 1, id: `x-${id}`, ...more});
const own = (level: number) => formatBlockTag({...headingTitleTag(level, NOW), id: `x-title${level}`});
export const withTitle = (heading: FakeElement, level: number) => [heading, title(heading, own(level))];

export type ExampleNote = {pages: FakeElement[][]; files?: Record<string, string>};

/** Headings with our titles, one under a title of the user, one marked, texts with and without a tag. */
export const essay = (): ExampleNote => {
  const byUser = box('Results', 200, {bold: 1, size: 44});
  return {
    pages: [
      [...withTitle(box('# The first steps', 200, {bold: 1, size: 48}), 1), box('A will grows slowly.', 400), box('It needs time.', 600)],
      [box('Later on.', 200, {tag: tag('later')}), ...withTitle(box('## Methods', 400, {tag: tag('methods'), bold: 1, size: 40}), 2), box('How it was done.', 600)],
      [byUser, title(byUser), box('What came out.', 400), box('Notes on it', 600, {tag: tag('marked', {d: 1})}), box('The rest.', 800)],
    ],
  };
};

/** Pages filled to the bottom: a heading that grows pushes text onto the next page. */
export const fullPages = (): ExampleNote => ({
  pages: [
    [...withTitle(box('# Short', 200, {bold: 1, size: 48}), 1), box('First.', 400, {height: 500}), box('Second.', 1000, {height: 400}), box('Third.', 1450, {height: 300})],
    [box('## Next', 200, {bold: 1, size: 40}), box('Fourth.', 400, {height: 700})],
  ],
});

/** The same words twice, an empty textbox, a small stray mark. */
export const oddities = (): ExampleNote => ({
  pages: [
    [box('## Twice', 200), box('The same.', 400), box('The same.', 600), box('', 800), stroke(1350, 1500, 6, 6)],
    [box('The same.', 200), box('Last.', 400)],
  ],
});

/** A textbox copied by the user, with its tag, and changed afterwards. */
export const copies = (): ExampleNote => ({
  pages: [
    [box('# Copies', 200), box('The first one.', 400, {tag: tag('copy')}), box('Between.', 600)],
    [box('The second one.', 200, {tag: tag('copy')}), box('Last.', 400)],
  ],
});

/** A textbox on another layer. */
export const layered = (): ExampleNote => ({
  pages: [[box('# Layers', 200), box('On the main layer.', 400), box('On another.', 600, {layer: 1})], [box('Last.', 200)]],
});

/** Handwriting beside the text. */
export const written = (): ExampleNote => ({
  pages: [
    [box('# Drawn', 200), box('Beside a sketch.', 400), stroke(300, 900, 500, 300)],
    [box('Without ink.', 200)],
  ],
});

/** A text, set-aside paragraphs and two thinking pages, the first with two pages and a link. */
export const thinking = (): ExampleNote => {
  const first = box('T1 · The question', 200, {tag: formatBlockTag({...thinkingTitleTag(1, NOW), id: 'x-t1'}), bold: 1, size: 48});
  const second = box('T2 · Scraps', 200, {tag: formatBlockTag({...thinkingTitleTag(2, NOW), id: 'x-t2'}), bold: 1, size: 48});
  const divider = box('Set aside', 200, {tag: formatBlockTag({...asideDividerTag(NOW), id: 'x-aside'}), bold: 1, size: 48});
  const linkTo = (id: string) => formatBlockTag({...linkTag(`x-${id}`, NOW), id: 'x-link'});
  return {
    pages: [
      [box('# The question', 200, {tag: tag('question')}), box('Who decides?', 400, {tag: tag('who')}), box('Nobody knows.', 600)],
      [box('# The answer', 200, {tag: tag('answer')}), box('Everybody.', 400)],
      [divider, box('Left over.', 400)],
      [first, link('The question · p. 1', 300, 0, linkTo('question')), box('A thought.', 600)],
      [box('It goes on.', 200)],
      [second, box('Loose ends.', 600), stroke(300, 900, 400, 200)],
    ],
  };
};

const ORIGINAL = '# Essay\n\nFirst paragraph.\n\nSecond paragraph.\n\n```\ncode\n```\n\n## Part two\n\n- one\n- two\n';
export const FILE_PATH = '/storage/emulated/0/Document/Essay.txt';

/** A linked text file with a divider, every kind of block, and a paragraph of the user's between them. */
export const linkedFile = (): ExampleNote => {
  const {blocks, eol, frontmatterEnd} = parseSourceBlocks(ORIGINAL);
  const at = (index: number, more: Partial<BlockTag> = {}) => tag(`b${index}`, {s: 's-1', i: index, ...more});
  const divider = box('Essay', 200, {tag: formatBlockTag({...dividerTag('s-1', NOW), id: 'x-divider'}), bold: 1, size: 48});
  const text = (index: number, top: number) =>
    box(blocks[index].role === 'protected' ? 'code' : blocks[index].text, top, {tag: at(index, blocks[index].role === 'protected' ? {k: 'x'} : {})});
  return {
    pages: [
      [divider, text(0, 400), text(1, 600), box('Added by hand.', 800)],
      [text(2, 200), text(3, 400), text(4, 600), text(5, 800)],
    ],
    files: {
      [FILE_PATH]: ORIGINAL,
      [`${PLUGIN_DIR}/sources/s-1.json`]: serializeSourceRecord({
        version: 1,
        sourceId: 's-1',
        filePath: FILE_PATH,
        notePath: NOTE_PATH,
        importedAt: '',
        original: ORIGINAL,
        eol,
        frontmatterEnd,
        blocks,
        removedProtected: [],
        lastWrittenAt: null,
        lastWrittenText: null,
        fileFingerprint: fingerprint(ORIGINAL),
      }),
      [`${PLUGIN_DIR}/sources/note-${noteKey(NOTE_PATH)}.json`]: serializeNoteLinks(withSources(newNoteLinks(NOTE_PATH, 'files'), ['s-1'])),
    },
  };
};

/** A paragraph taller than a page and one cut in pieces before, then an empty page. */
export const longText = (): ExampleNote => ({
  pages: [
    [box('# Long', 200), box(Array.from({length: 160}, (_, index) => `Sentence number ${index + 1} is here.`).join(' '), 400, {height: 1400, tag: tag('long')})],
    [box('The start of a list', 200, {tag: tag('list', {s: 's-9', i: 3})}), box('and its end.', 400, {tag: tag('rest', {s: 's-9', i: 3, p: 1})})],
    [],
    [box('After an empty page.', 200)],
  ],
});
