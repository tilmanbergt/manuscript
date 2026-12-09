#!/usr/bin/env node
// The plugin's icons (docs/dev/history/technical-design-icons.md): the plugin icon and one icon per
// toolbar button, drawn as black lines on a transparent ground, in the spirit of the help
// pictures. Each icon is an SVG on a 96 × 96 grid; the toolbar icons are rendered at 48 px, the
// plugin icon at 96 px. Output: assets/icons/*.png with their sizes and a hash in icons.json.
// The PNGs are committed; index.js and PluginConfig.json point at them.
//
//   npm run icons                    draw them when this script changed
//   node scripts/icons.mjs --check   fail when an icon is missing or stale (in npm run check)
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'assets', 'icons');
const META = join(OUT, 'icons.json');

/** File name → pixel size. The toolbar's icons are 48 px as before; the plugin list gets 96 px. */
const ICONS = {
  'plugin.png': 96,
  'manuscript.png': 48,
  'split-textbox.png': 48,
  'insertion-replacement.png': 48,
  'comment-image.png': 48,
};

function hashOf() {
  return createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url), 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 16);
}

if (process.argv.includes('--check')) {
  const meta = existsSync(META) ? JSON.parse(readFileSync(META, 'utf8')) : null;
  const missing = Object.keys(ICONS).filter(name => !existsSync(join(OUT, name)));
  if (!meta || missing.length > 0) {
    console.error(`icons: missing ${missing.join(', ') || 'icons.json'}: run npm run icons.`);
    process.exit(1);
  }
  if (meta.hash !== hashOf()) {
    console.error('icons: out of date: run npm run icons.');
    process.exit(1);
  }
  console.log(`icons: ${Object.keys(ICONS).length} up to date.`);
  process.exit(0);
}

const require = createRequire(import.meta.url);
const opentype = (await import('opentype.js')).default;
const {Resvg} = await import('@resvg/resvg-js');

function font(file) {
  const bytes = readFileSync(require.resolve(file));
  return opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}
/** Typewriter letters for "ms" (Courier Prime, SIL Open Font License; only its outlines are drawn). */
const typewriter = font('@fontsource/courier-prime/files/courier-prime-latin-700-normal.woff');
/** The number in the ring, as the help pictures write it. */
const sans = font('@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff');

/** A text's outline, centred on x, with its baseline at y. */
function centred(f, text, size, x, y) {
  const width = f.getAdvanceWidth(text, size);
  return f.getPath(text, x - width / 2, y, size).toPathData(2);
}

const LINE = 'fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round"';

/** "ms" in typewriter letters, the s struck through by a slash like the one-letter mark. */
function ms() {
  const letters = centred(typewriter, 'ms', 70, 48, 64);
  // The slash is a pen stroke on top of the letters, a little past the s at both ends, as the
  // one-letter mark is drawn.
  return `<path d="${letters}" fill="#000"/><path d="M56 76 Q70 52 86 22" ${LINE} stroke-width="6"/>`;
}

/** A textbox split in two: the new upper box dashed, the lower one solid, each with lines of text. */
function textboxTools() {
  return [
    `<rect x="12" y="10" width="72" height="32" rx="4" ${LINE} stroke-width="4.5" stroke-dasharray="9 7"/>`,
    `<path d="M22 22 H74 M22 32 H62" ${LINE} stroke-width="4.5"/>`,
    `<rect x="12" y="54" width="72" height="32" rx="4" ${LINE} stroke-width="4.5"/>`,
    `<path d="M22 66 H74 M22 76 H54" ${LINE} stroke-width="4.5"/>`,
  ].join('');
}

/** A V drawn with a confident pen, its legs curving inward, the number's ring between them. */
function insertionReplacement() {
  const number = centred(sans, '1', 20, 48, 35);
  return [
    `<path d="M6 8 Q36 30 46 88 Q60 30 90 8" ${LINE} stroke-width="7"/>`,
    `<circle cx="48" cy="28" r="13" ${LINE} stroke-width="3.5"/>`,
    `<path d="${number}" fill="#000"/>`,
  ].join('');
}

/** The signs a comment and an image get on the page: a speech bubble with "C" and a double frame. */
function commentImage() {
  const c = centred(sans, 'C', 26, 35, 37);
  return [
    `<path d="M14 8 H56 Q62 8 62 14 V42 Q62 48 56 48 H32 L22 58 V48 H14 Q8 48 8 42 V14 Q8 8 14 8 Z" ${LINE} stroke-width="4.5"/>`,
    `<path d="${c}" fill="#000"/>`,
    `<rect x="40" y="56" width="48" height="32" rx="2" ${LINE} stroke-width="4"/>`,
    `<rect x="47" y="63" width="34" height="18" rx="1" ${LINE} stroke-width="3"/>`,
  ].join('');
}

const DRAWINGS = {
  'plugin.png': ms,
  'manuscript.png': ms,
  'split-textbox.png': textboxTools,
  'insertion-replacement.png': insertionReplacement,
  'comment-image.png': commentImage,
};

mkdirSync(OUT, {recursive: true});
const meta = {hash: hashOf(), icons: {}};
for (const [name, size] of Object.entries(ICONS)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">${DRAWINGS[name]()}</svg>`;
  const png = new Resvg(svg, {fitTo: {mode: 'width', value: size}, font: {loadSystemFonts: false}}).render().asPng();
  writeFileSync(join(OUT, name), png);
  meta.icons[name] = {size, bytes: png.length};
  console.log(`icons: ${name} ${size} x ${size} (${(png.length / 1024).toFixed(1)} KB)`);
}
writeFileSync(META, `${JSON.stringify(meta, null, 2)}\n`);
