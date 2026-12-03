/**
 * TEMPORARY - Font experiments (technical-design-fonts-layout.md §6, S0). Checks on the device what
 * the font design assumes, before it is built:
 * - F1 where the bundled Andika (a Metro asset) lies on the device, and whether it loads from there;
 * - F2 its line height next to the system font's;
 * - F3 which font folders can be listed and which of their files load (and how long a check takes);
 * - F4 which font path, size and bold the textboxes on the current page carry (to see what NOTE
 *   writes after the user chose Andika in its own font picker).
 * Install Andika (test) copies the bundled file into MyStyle/fonts - the one write outside the
 * plugin's places, on the user's tap only, as §3.4 designs it. Never overwrites a file there.
 * Results go to EXPORT. Removed with its buttons before the next release.
 */
import {
  ANDIKA_FILE_NAME,
  BUNDLED_ANDIKA_SIZE,
  DEVICE_FONT_DIR,
  fontExperimentsFileName,
  type InstallTestResult,
  lineHeight,
  probeKind,
  type Probe,
  summarizeFontFacts,
  SYSTEM_FONT_DIR,
} from '../domain/fontExperiments';
import {buildFontFallbackPaths, NOTE_SYSTEM_FONT_PATH, PLUGIN_FONT_DIR, USER_FONT_DIR} from '../domain/fontPaths';
import {TEXT_TYPE_NORMAL} from '../domain/textboxModel';
import {writeJsonExportFile} from '../storage/exportFile';
import {copyFontFile, fileSize, listFontFiles, type FontFileEntry} from '../storage/fontFiles';
import {bundleScriptUrl, resolveBundledAsset} from '../supernote/bundledAsset';
import {readNoteInfo, readPageElements, recycleElements} from '../supernote/noteElements';
import {probeFontFile} from '../supernote/textboxMetrics';
import {currentVersionLine} from './problemReport';

// Metro bundles these as assets (`ttf` is a default asset type, `txt` is added in metro.config.js).
const ANDIKA_ASSET: number = require('../../assets/fonts/Andika-Regular.ttf');
const OFL_ASSET: number = require('../../assets/fonts/OFL.txt');

/** At most this many files per folder are probed, so a folder of hundreds can't stall the screen. */
const MAX_PROBES_PER_FOLDER = 40;


async function probe(path: string, fallbacks: string[] = []): Promise<Probe> {
  const start = Date.now();
  const measured = await probeFontFile(path, fallbacks);
  return {
    path,
    status: measured?.typefaceStatus ?? null,
    kind: probeKind(measured?.typefaceStatus),
    lineHeight: measured ? lineHeight(measured.layoutHeight, measured.lineCount) : null,
    ms: Date.now() - start,
  };
}

/** F1: the bundled files as the device sees them. */
async function bundledFiles(): Promise<Record<string, unknown> & {andikaPath: string | null; andikaSize: number | null}> {
  const andika = resolveBundledAsset(ANDIKA_ASSET);
  const ofl = resolveBundledAsset(OFL_ASSET);
  const andikaSize = andika.path ? await fileSize(andika.path) : null;
  return {
    scriptUrl: bundleScriptUrl(),
    andika: {...andika, size: andikaSize, expectedSize: BUNDLED_ANDIKA_SIZE},
    ofl: {...ofl, size: ofl.path ? await fileSize(ofl.path) : null},
    andikaPath: andika.path,
    andikaSize,
  };
}

async function folder(dir: string, probeEach: boolean, withCopies = false): Promise<Record<string, unknown> & {files: FontFileEntry[]; listed: boolean; probes: Probe[]}> {
  const listing = await listFontFiles(dir);
  if (!listing.ok) {
    return {dir, listed: false, error: listing.error, files: [], probes: []};
  }
  const probes: Probe[] = [];
  const withCopy: Probe[] = [];
  if (probeEach) {
    for (const file of listing.files.slice(0, MAX_PROBES_PER_FOLDER)) {
      const path = `${dir}/${file.name}`;
      probes.push(await probe(path));
      if (withCopies) {
        withCopy.push(await probe(path, buildFontFallbackPaths(path)));
      }
    }
  }
  return {dir, listed: true, count: listing.files.length, files: listing.files, probes, ...(withCopies ? {probesWithCopies: withCopy} : {})};
}

/** F4: font path, size and bold of the current page's textboxes (no text). */
async function pageTextboxFonts(): Promise<Array<{fontPath: string | null; fontSize: number | null; bold: number | null}>> {
  const {notePath, currentPage} = await readNoteInfo();
  const elements = await readPageElements(notePath, currentPage, 'Could not read this page.');
  try {
    return elements
      .filter(element => element.type === TEXT_TYPE_NORMAL && element.textBox)
      .map(element => ({
        fontPath: element.textBox?.fontPath ?? null,
        fontSize: element.textBox?.fontSize ?? null,
        bold: element.textBox?.textBold ?? null,
      }));
  } finally {
    await recycleElements(elements);
  }
}

export type FontExperimentsResult = {path: string; summary: string};

/** Runs F1–F4 and writes the results to EXPORT. Reads only; writes nothing but the result file. */
export async function runFontExperiments(onProgress: (text: string) => void): Promise<FontExperimentsResult> {
  const createdAt = new Date().toISOString();
  const errors: string[] = [];
  const guard = async <T>(label: string, work: () => Promise<T>, fallback: T): Promise<T> => {
    onProgress(`${label}…`);
    try {
      return await work();
    } catch (error) {
      console.warn('[FontExperiments] step failed', label, String(error));
      errors.push(`${label}: ${String(error)}`);
      return fallback;
    }
  };

  const bundled = await guard('F1 bundled files', bundledFiles, {andikaPath: null, andikaSize: null});
  const assetProbe = bundled.andikaPath ? await guard('F2 Andika from the bundle', () => probe(bundled.andikaPath as string), null) : null;
  const systemProbe = await guard('F2 system font', () => probe(NOTE_SYSTEM_FONT_PATH), null);
  const installedPath = `${USER_FONT_DIR}/${ANDIKA_FILE_NAME}`;
  const installedSize = await fileSize(installedPath);
  const installedProbe = installedSize !== null ? await guard('F2 Andika in MyStyle/fonts', () => probe(installedPath), null) : null;

  const device = await guard('F3 .data/fonts', () => folder(DEVICE_FONT_DIR, true, true), null);
  const user = await guard('F3 MyStyle/fonts', () => folder(USER_FONT_DIR, true), null);
  const copies = await guard('F3 MyStyle/Manuscript/fonts', () => folder(PLUGIN_FONT_DIR, true), null);
  const system = await guard('F3 /system/fonts', () => folder(SYSTEM_FONT_DIR, false), null);
  const textboxes = await guard('F4 textboxes on this page', pageTextboxFonts, []);

  const andikaLine = (installedProbe ?? assetProbe)?.lineHeight ?? null;
  const systemLine = systemProbe?.lineHeight ?? null;
  const summary = summarizeFontFacts({
    assetPathFound: bundled.andikaSize !== null,
    assetLoads: assetProbe?.kind === 'loaded',
    deviceFolderListed: Boolean(device?.listed),
    deviceFontCount: device?.files.length ?? 0,
    deviceFontsLoadable: device?.probes.filter(item => item.kind === 'loaded').length ?? 0,
    andikaInstalled: installedSize !== null,
    andikaLineRatio: andikaLine && systemLine ? Math.round((andikaLine / systemLine) * 100) / 100 : null,
  });

  onProgress('Writing the results…');
  const path = await writeJsonExportFile(fontExperimentsFileName(createdAt), {
    kind: 'manuscript-font-experiments',
    createdAt,
    version: currentVersionLine(),
    summary,
    bundled,
    probes: {asset: assetProbe, system: systemProbe, installed: installedProbe, installedSize},
    folders: {
      device,
      user,
      copies,
      system: system ? {dir: system.dir, listed: system.listed, count: system.files.length, hasNoteSystemFont: system.files.some(file => NOTE_SYSTEM_FONT_PATH.endsWith(`/${file.name}`)), names: system.files.slice(0, 30).map(file => file.name), error: system.error} : null,
    },
    textboxes,
    errors,
  });
  return {path, summary};
}


/**
 * Install Andika (test): copies the bundled file into MyStyle/fonts as §3.4 designs it (never
 * overwrites), then checks the copy loads. Doesn't change any setting or textbox.
 */
export async function installAndikaTest(): Promise<InstallTestResult> {
  const {path: source} = resolveBundledAsset(ANDIKA_ASSET);
  if (!source) {
    return {outcome: 'failed', attempts: ['the bundled font has no file path'], targetSize: null, source: null, probe: null};
  }
  const result = await copyFontFile(source, USER_FONT_DIR, ANDIKA_FILE_NAME);
  console.log('[FontExperiments] install', result.outcome, result.attempts.join(' | '));
  const loaded = result.outcome === 'failed' ? null : await probe(`${USER_FONT_DIR}/${ANDIKA_FILE_NAME}`);
  return {...result, source, probe: loaded};
}

