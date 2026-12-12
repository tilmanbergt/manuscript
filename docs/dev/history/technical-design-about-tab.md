# Technical design: Settings → About

Issue: #103 · Release: 0.5.0 · Layout after Kept GTD's Settings → About (`src/screens/settings/AboutTab.tsx` in tilmanbergt/kept-gtd).

## 1. Goal

One place that tells the user which Manuscript build they run, what changed in the last
versions and where to report a problem, in the same layout as Kept GTD's About tab.

## 2. Agreed scope

- A sixth Settings tab **About** after Diagnostics, two columns.
- Left: "Manuscript 0.5.0 alpha", the slogan "Edit like it's paper. Keep it as text.",
  "Formerly Textbox Tools", build number and date, commit with a note on development builds,
  device and Android version, sn-plugin-lib version, the project address; below them
  "Problems and ideas" (an issue on GitHub, Write Diagnostic Data for a bug).
- Right: "What's new" from the bundled CHANGELOG, the last three versions as text choices, paged.
- The version line leaves Settings → Diagnostics.
- Not taken over from Kept GTD: the update check (Manuscript has none) and the wordmark.

## 3. Design

### 3.1 Bundled changelog

`scripts/version.mjs` (run by `npm run gen` and by the build) writes `src/generated/changelog.ts`
next to `buildInfo.ts`: `selectChangelogForApp` (`scripts/lib/versioning.mjs`) takes the
Unreleased section first, when it isn't empty and the build is not a release, then the newest
released sections, three in all; `renderChangelogTs` writes them with `CHANGELOG_TOTAL`, the
number of sections in CHANGELOG.md, so About knows whether to point to GitHub for older ones.
Three keep the choices on one line and the bundle small.

### 3.2 Texts

`domain/aboutText.ts` (pure, Jest tests in `__tests__/domain/aboutText.test.ts`):
`buildVersionText` (the release, the next version with its stage, else the build label, as in
Kept GTD), `buildLine`, `commitLine`, `deviceLine` (problem report's `ReportDevice` without the
firmware fingerprint), `releaseTabLabel` and `releaseHeader` (Unreleased is named after the
release it is for, "0.5.0 (in progress)"), and `changelogSegments`: the markdown as
`TextSegment`s for `ui/PagedText` (headings bold with an empty line before, bullets "•", indented
bullets, continuation lines joined, backticks and `**` dropped).

### 3.3 Screen

`screens/manuscript/settings/AboutSettings.tsx`: a row; the left column (42 %) uses `Hint` and
`Section` from `SettingsParts.tsx`, the right column `Section` with the new `fill` prop so the
paged notes get the height left. The version choice is `ui/TextChoices` (small), the notes
`ui/PagedText` with the release header; a new version resets the page. The device comes from
`actions/problemReport.ts` `reportDevice`, read once per mount.

`currentVersionLine` and `domain/problemReport.ts` `versionLine` had only Diagnostics as user and
are removed.

## 4. Quality

- Agreed with Tilman before building (thread "Add About page to settings"); scope as in §2.
- Reuse: `PagedText`, `TextChoices`, `SettingsParts`, `parseChangelog`, `reportDevice`; the only
  new element is `Section`'s `fill`. No duplicates: the old version line is removed.
- Layers: pure texts in `domain/`, the generator in `scripts/`, the screen in `screens/`. Files
  well under 1,000 lines.
- State: the chosen version lives in the component while the tab is shown; nothing is stored.
- Side effects: Diagnostics loses one line; nothing else reads `generated/changelog.ts`. A
  release build has no Unreleased section.
- Tests: `aboutText.test.ts`, the generator in `test-versioning.mjs`, the screen in
  `__tests__/ui/aboutTab.test.tsx`. On the device: layout on the A5 X, paging, version choices.
- Product principles: read-only screen, no network, no note touched.

## 5. As built

As designed (commit naming #103 on `feature/page-workspace`).
