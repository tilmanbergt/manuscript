/**
 * TEMPORARY - pure parts of the Font experiments (technical-design-fonts-layout.md §6, S0): the
 * file name, how a probe's status is read, and the one-line summary. The experiments themselves are
 * `actions/fontExperiments.ts`. Removed with the button before the next release.
 */

/** Size of the bundled Andika-Regular.ttf (Andika 7.000, SIL), to check a copy is complete. */
export const BUNDLED_ANDIKA_SIZE = 802572;
export const ANDIKA_FILE_NAME = 'Andika-Regular.ttf';
/** The NOTE app's own fonts (host facts §4). */
export const DEVICE_FONT_DIR = '/storage/emulated/0/.data/fonts';
export const SYSTEM_FONT_DIR = '/system/fonts';

export function fontExperimentsFileName(createdAt: string): string {
  return `manuscript-font-experiments-${createdAt.replace(/[:.]/g, '-')}.json`;
}

/**
 * How a probe of one font file came out: "loaded" exactly from that file, "fallback" from one of
 * the copies, "default" when Android's default typeface was used, "none" when the native module
 * didn't answer.
 */
export type ProbeKind = 'loaded' | 'fallback' | 'default' | 'none';

export function probeKind(typefaceStatus: string | null | undefined): ProbeKind {
  if (typeof typefaceStatus !== 'string') {
    return 'none';
  }
  if (typefaceStatus === 'loaded') {
    return 'loaded';
  }
  if (typefaceStatus.startsWith('loaded from')) {
    return 'fallback';
  }
  return 'default';
}

/** Height of one line in a probe of `lineCount` lines, rounded to 0.1. */
export function lineHeight(layoutHeight: number, lineCount: number): number | null {
  if (!(lineCount > 0) || !(layoutHeight > 0)) {
    return null;
  }
  return Math.round((layoutHeight / lineCount) * 10) / 10;
}

export type FontExperimentFacts = {
  assetPathFound: boolean;
  assetLoads: boolean;
  deviceFolderListed: boolean;
  deviceFontCount: number;
  deviceFontsLoadable: number;
  andikaInstalled: boolean;
  andikaLineRatio: number | null;
};

/** One line for the screen: the answers S0 is after. */
export function summarizeFontFacts(facts: FontExperimentFacts): string {
  const parts = [
    facts.assetPathFound ? (facts.assetLoads ? 'bundled Andika found and loads' : 'bundled Andika found, does not load') : 'bundled Andika not found as a file',
    facts.deviceFolderListed
      ? `.data/fonts listed: ${facts.deviceFontCount} fonts, ${facts.deviceFontsLoadable} load directly`
      : '.data/fonts not listed',
    facts.andikaInstalled ? 'Andika is in MyStyle/fonts' : 'Andika not in MyStyle/fonts',
  ];
  if (facts.andikaLineRatio !== null) {
    parts.push(`Andika lines ${facts.andikaLineRatio}× the system font's`);
  }
  return parts.join('; ');
}

export type Probe = {path: string; status: string | null; kind: ProbeKind; lineHeight: number | null; ms: number};

export type InstallTestResult = {
  outcome: 'copied' | 'same' | 'different' | 'failed';
  attempts: string[];
  targetSize: number | null;
  source: string | null;
  probe: Probe | null;
};

/** The status line for Install Andika (test). */
export function installResultText(result: InstallTestResult): string {
  const loads = result.probe ? ` It ${result.probe.kind === 'loaded' ? 'loads' : `does not load (${result.probe.status})`}.` : '';
  switch (result.outcome) {
    case 'copied':
      return `Andika copied to MyStyle/fonts (${result.attempts.join('; ')}).${loads}`;
    case 'same':
      return `Andika is already in MyStyle/fonts - nothing written.${loads}`;
    case 'different':
      return `A different ${ANDIKA_FILE_NAME} is already in MyStyle/fonts - left as it is.${loads}`;
    default:
      return `Andika could not be copied: ${result.attempts.join('; ') || 'no attempt'}.`;
  }
}
