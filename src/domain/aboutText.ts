/**
 * The texts of Settings → About (technical-design-about-tab.md §3): the version as the user sees
 * it, the build and device lines, and the CHANGELOG's markdown as paged text for "What's new".
 * Pure; the caller passes generated/buildInfo.ts's BUILD_INFO, generated/changelog.ts's releases
 * and the device as problemReport's ReportDevice.
 */
import type {ReportDevice} from './problemReport';
import type {TextSegment} from './textPages';

/** What About reads of BUILD_INFO. */
export interface AboutBuild {
  version: string;
  label: string;
  nextVersion: string | null;
  stage: string | null;
  release: boolean;
  versionCode: number;
  builtAt: string;
  commit: string;
  dirty: boolean;
}

/** What About reads of a bundled CHANGELOG section. */
export interface AboutRelease {
  version: string;
  date: string | null;
  markdown: string;
}

/**
 * "0.5.0" for a release, "0.5.0 alpha" for a build towards the next version, else the build label
 * ("0.3.0+dev.a1b2c3d"): `version` stays the last release until scripts/release.ps1 sets the new
 * one, so a build towards the next release names that release and its stage.
 */
export function buildVersionText(build: AboutBuild): string {
  if (build.release) {return build.version;}
  if (build.nextVersion && build.stage) {return `${build.nextVersion} ${build.stage}`;}
  return build.label;
}

/** "build 473462 · 2026-12-12"; "dev" stands for the build number of a build made outside buildPlugin. */
export function buildLine(build: AboutBuild): string {
  return `build ${build.versionCode || 'dev'} · ${build.builtAt.slice(0, 10)}`;
}

/** "commit a1b2c3d", with a note when the build is not a release. */
export function commitLine(build: AboutBuild): string {
  const note = build.release ? '' : build.dirty ? ' · development build, uncommitted changes' : ' · development build';
  return `commit ${build.commit}${note}`;
}

/** "Ratta Supernote A5 X · Android 8.1", without the firmware fingerprint; null when nothing is known. */
export function deviceLine(device: ReportDevice): string | null {
  const model = [device.manufacturer, device.model].filter(Boolean).join(' ');
  const android = device.os?.split(' · ')[0] ?? '';
  return [model, android].filter(Boolean).join(' · ') || null;
}

/** The release's tab: its version, the Unreleased section named after the release it is for. */
export function releaseTabLabel(release: AboutRelease, nextVersion: string | null): string {
  if (release.version !== 'Unreleased') {return release.version;}
  return nextVersion ?? 'Unreleased';
}

/** The line above the release's notes: "0.3.0 · 2026-12-09", "0.5.0 (in progress)". */
export function releaseHeader(release: AboutRelease, nextVersion: string | null): string {
  if (release.version === 'Unreleased') {return nextVersion ? `${nextVersion} (in progress)` : 'Not yet released';}
  return release.date ? `${release.version} · ${release.date}` : release.version;
}

/**
 * CHANGELOG markdown as text segments for ui/PagedText: "### Added" becomes a bold heading with an
 * empty line before it, "- item" a bullet ("  - item" an indented one), a line that continues a
 * bullet joins it, other lines stay paragraphs. Backticks and ** are dropped: the notes are read,
 * not formatted.
 */
export function changelogSegments(markdown: string): TextSegment[] {
  const blocks: {text: string; heading: boolean}[] = [];
  let continuing = false;
  for (const raw of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      continuing = false;
      continue;
    }
    const heading = /^#{3,}\s+(.*)$/.exec(line);
    const bullet = /^(\s*)[-*]\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({text: inline(heading[1]), heading: true});
      continuing = false;
    } else if (bullet) {
      const indent = bullet[1].length >= 2 ? '    ' : '';
      blocks.push({text: `${indent}• ${inline(bullet[2])}`, heading: false});
      continuing = true;
    } else if (continuing && blocks.length > 0) {
      blocks[blocks.length - 1].text += ` ${inline(line.trim())}`;
    } else {
      blocks.push({text: inline(line.trim()), heading: false});
      continuing = true;
    }
  }
  const segments: TextSegment[] = [];
  blocks.forEach((block, index) => {
    const before = index === 0 ? '' : block.heading ? '\n\n' : '\n';
    if (before) {segments.push({text: before});}
    segments.push(block.heading ? {text: block.text, style: 'heading'} : {text: block.text});
  });
  return segments;
}

function inline(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]*)`/g, '$1');
}
