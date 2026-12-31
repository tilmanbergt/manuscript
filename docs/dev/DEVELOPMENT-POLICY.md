# Manuscript development policy

> **About this document.** The one document that says what has to be true after every change and
> before every release. It applies to everyone who changes the code - in practice mostly Claude,
> working with Tilman - and is checked point by point at the end of every feature, bugfix and
> release. Like every living document (§5) it states the rules as they apply now; change it in the
> same change that shows a rule is wrong or missing (§10).

How good the work must be - agreement before building, reuse, maintainability, robustness,
tests - is in `QUALITY-STANDARDS.md`; every design and change goes through its checklist.

If a change can't follow a rule here, say so explicitly in the change (commit message, design doc
or code comment) and why. Silent exceptions are not allowed.

## 1. How work is done

1. **Features: requirements, then design, then implementation.**
   - Requirements are clarified in conversation first: questions, edge cases, decisions.
   - Then a technical design in `docs/dev/history/technical-design-<topic>.md`: requirements as
     decided, current state, design, files, test plan (what Jest covers, what the device test
     covers), quality (`QUALITY-STANDARDS.md` §9), open points.
   - Implementation starts only after the design is approved. The design doc gets an
     **"As built"** section when it's done.
2. **Bugs: exact failure, then root cause, then fix.** Pin down the exact failure (steps, device,
   version, message or log), find the root cause in the code, write a Jest test that fails for it
   where the cause is testable, then fix it. No fixes based on guesses. If diagnosis needs more
   data, add logging first.
3. **Small, verified steps.** Every step ends with the checks in §6 passing.
4. **Ideas that come up on the way** become a GitHub issue (§5), not part of the current change.
5. **Every piece of serious work starts from a GitHub issue.** A feature has its `enhancement`
   issue before requirements are written down; a bug has its `bug` issue with the steps to
   reproduce before the fix; technical debt that is not fixed at once has its `tech-debt` issue.
   Only an early idea in exploration may stay in conversation until it becomes a feature. Small
   chores (typos, doc touch-ups, dependency bumps) and release steps need no issue. Every commit
   and pull request of issue work names its issue (`Fixes #12` when it finishes it, `Refs #12`
   otherwise).
6. **Few branches, few pull requests.** `main` is always releasable. Work goes into one branch
   per release or larger feature (`release/<version>`, e.g. `release/0.6.0`); every session working
   on it commits directly there, without its own branch or pull request. That branch gets one pull
   request into `main`, which carries CI, the code review and Tilman's merge (`--no-ff`). Small
   changes (a doc change, a one-commit fix that needs no device test) go straight onto `main`; an
   urgent fix to a released `main` gets its own `hotfix/<issue>-<name>` branch. The rules are in
   `RELEASING.md` §2. The 0.5.0 work branch is `feature/page-workspace` (pull request #78).

## 2. Product principles

- **Your text is never lost.** Every action that changes a note shows a preview first and asks
  for confirmation. (The typing screen is its own preview: it shows the text and says when a new
  page is needed, and Apply there writes at once.) With Create a backup before changes on (Settings → Export → Backups, off by
  default, Tilman's decision for #101), the affected text is written to a backup file in the plugin
  folder before the first change to a page; if that backup fails, nothing is changed. Every action
  goes through `backupBeforeChange` (`src/storage/backupFile.ts`), which applies the switch.
- **Built on Supernote features.** The plugin works with the NOTE app's own textboxes, pages,
  lasso and toolbar, and with plain files (text import, DOCX export) - no data of its own that
  only the plugin can read.
- **Calm and made for e-ink.** Few, clear screens; no notifications; nothing changes without the
  user asking for it.
- **Network only on request.** The plugin uses the network only when the user taps Download in
  Import from URL: one GET of the address they typed (`supernote/httpFetch.ts`, the only network
  code; ESLint refuses the network globals everywhere else). It sends nothing from the device
  beyond that request, keeps no connection open, runs nothing in the background and never polls.
  Its permissions are file read and write, asked at start, and INTERNET, asked right before the
  first download of a session.
- **No side effects outside the task.** The plugin never touches the clipboard (an ESLint rule
  refuses it), writes only the files the user's action is about (the note, a linked or chosen
  file, EXPORT) and its own private folder, and deletes files only in its own private folder.
  Permissions follow least privilege: no FILE:DELETE. `docs/REVIEW-NOTES.md` lists every file
  operation for the InkHub review; a change to them updates it.
- **Heuristics are explained.** Marker recognition, text measurement and splitting rely on
  heuristics and calibration values. Each one says in a comment why it works this way, and a
  change to one is tested on the device.

## 3. Architecture rules

The architecture as built is described in `design-overview.md`. These rules are binding:

- **Layers.** Code under `src/` lives in one layer: `domain/` (pure logic), `utils/`,
  `supernote/` (SDK and native calls), `storage/` (file I/O), `actions/` (the flows behind the
  buttons), `ui/`, `screens/` (`design-overview.md` §2). A layer imports only from the layers
  below it; ESLint enforces this, and the rule is never switched off.
- **Pure logic is separate.** Logic that needs no device lives in `src/domain/` without React
  Native, `sn-plugin-lib` or file access - not even `import type` from the SDK; the domain types
  in `domain/textboxModel.ts` stand in for SDK types. New pure logic goes there, with Jest tests
  in `__tests__/domain/`. Something the logic needs from the device (a text measurement) is
  passed in as a parameter.
- **Reuse the shared textbox core** (`domain/geometry.ts`, `hitTesting.ts`, `textboxLayout.ts`,
  the pagination) instead of adding local helpers. Textbox height has one source of truth:
  `supernote/textboxMetrics.ts` with the native `TextboxMetrics` module. SDK calls go through
  `src/supernote/` (`noteElements.ts`, `sdkResult.ts`, `sdkElements.ts`) rather than being
  repeated in flows: `actions/` imports only types from `sn-plugin-lib` (ESLint enforces it).
- **One way in, one way out of the note.** What the card shows and plans comes from the note in memory,
  read through `actions/note/noteReader.ts`. A change of the note's text is a `NoteEdit`
  (`domain/note/edit.ts`) carried out by `actions/note/noteWriter.ts`: new text is on the page before
  old text goes. The card hands its changes to `actions/note/changeNote.ts`, which shows them at once and
  writes them in turn. ESLint keeps the writing calls out of other actions; only the lasso actions still
  go their own way. Every changing SDK call goes through `supernote/noteWrites.ts`.
- **Page-size pixels everywhere.** Coordinates are the page's pixels: no EMR, no `PointUtils`, no
  `Element.maxX/maxY`. The one exception is the pen-up record, which converts EMR points itself
  (`domain/penCoordinates.ts`). An `sn-plugin-lib` upgrade is a deliberate step with a device test.
- **Device paths** are joined with `/` only, and taken apart and put together with
  `domain/devicePath.ts` (`fileName`, `folderOf`, `joinPath`, `withoutExtension`, `shownFolder`).
  The plugin writes only to its own folder (`PluginManager.getPluginDirPath()`: backups,
  `settings.json`, `pen-edits/`), the app's document folder (`RNFS.DocumentDirectoryPath`:
  temporary files) and the EXPORT folder
  (`FileUtils.getExportPath()`: DOCX and JSON exports). It reads text files from the folders
  the Supernote grants plugins (chosen with the Supernote file selector) and writes a linked file
  back where it is - only after the user's Apply or Update, and only when the file didn't change
  outside since the plugin last read or wrote it; a copy next to it or into EXPORT on Save as copy /
  Save to EXPORT (`technical-design-source-link.md`).
  In a folder bound to a note as ordered, it writes the folder's `index.txt` (a list of
  `[[links]]`, the plugin's own file) on import and Update, and lists the folder's `.txt` files
  (`technical-design-linked-files.md`); it never deletes or renames a user's file. Import from URL
  saves each download as a new `.txt` in the folder the user chose (INBOX by default), or in
  EXPORT when that folder can't be written; it never overwrites a file
  (`technical-design-import-from-url.md`).
  It reads font files from `/system/fonts`, `MyStyle/fonts` and
  `MyStyle/Manuscript/fonts`, and lists the last two. It writes `MyStyle/fonts/Andika-Regular.ttf`
  only on the user's Install in Settings → Layout, and never over an existing file
  (`technical-design-fonts-layout.md` §3.4). A new place needs a line in the README and in
  `supernote-host-facts.md` if the host restricts it.
- **Host calls are checked.** Every `sn-plugin-lib` call's result is checked for success; a
  failure becomes an error with a message the user can understand.
- **The pluginID never changes** (`PluginConfig.json`: `wkx45auazdre2crs`).
- **File size.** Files stay at or below 1,000 lines; split by responsibility.

## 4. UI and logging rules

- **Target:** the Supernote NOTE app, developed and tested on the A5 X. Grayscale only: color never carries meaning.
- **No scrolling.** Every screen is a bounded flex column in `src/ui/ScreenFrame.tsx` (header,
  body with the status line over its lower edge, footer with progress and one primary button). Long lists page with
  `ui/PagedSection.tsx`, long text with `ui/PagedText.tsx`; arrows show only when there is more.
  ESLint forbids `ScrollView`, `FlatList` and `SectionList`. Styles come from `ui/theme.ts`;
  meaning is carried by weight, underline and strikethrough, never by colour.
- **Destructive actions** go through a review screen that shows the change; its primary button is the verb
  ("Apply page", "Apply"), and the result message says what was done and names the backup file when one was written. A review
  screen stays open after the change with the result, its primary button turning into Close.
- **Footer buttons** have at most 14 characters, no file names, and no numbers except a page to go
  to; the details are in the accessibility label and in the status line (`domain/footerButtons.ts`).
- **Labels** are short, English and the same everywhere (toolbar button, dialog title, status
  text). `src/domain/textboxActionKinds.ts` holds one label and one progress text per action kind.
- **Logging:** log lines start with the module in brackets, e.g. `[EditMarkerActions] stage`.
  Every caught error is either shown to the user or logged, with enough context to find the
  cause. Logs never contain more of the user's text than the diagnosis needs; prefer counts and
  ids. Lines go through `utils/log.ts` (`logInfo`, `logWarn`, `logError`; ESLint
  refuses `console`). Every warning and error also goes into the session's errors
  (`utils/errorLog.ts`, newest 50, memory only), which **Write Diagnostic Data** writes to its file:
  bug reports ask for that file. A screen crash is caught by the error boundary in `ScreenFrame`.

## 5. Documentation in the same change

A change is not done while the docs describe the old behavior.

- **Code comments** say what the code does and why, as it is now: constraints, invariants,
  non-obvious behavior, a reference to the design doc section. No dates, no "used to",
  "previously", "no longer", no change history - history lives in git and in the design
  documents.
- **CHANGELOG.md**: every user-visible change gets a line under `## [Unreleased]` (Added, Changed,
  Fixed, Removed), written for users. This text becomes the GitHub release notes.
- **README.md**: update "Main Features" when a feature is added, removed or changed. "Edit marks
  at a glance" mirrors the help's overview (`MARK_HELP` in `src/domain/markHelp.ts`, the icons in
  `docs/user/images/marks/`); `__tests__/readmeMarks.test.ts` fails when a mark, its name or its line
  differs.
- **Developer docs** come in two kinds (list in `docs/dev/README.md`):
  - **Living documents** live directly in `docs/dev/` and describe the current state in present
    tense: no history, no open questions, no plans. Each starts with a short "About this
    document" note. Update the affected one in the same change.
  - **Historical documents** (`technical-design-*.md`, device test records) live in
    `docs/dev/history/`. They are written for one feature or release, get their "As built"
    section, and are then left alone.
- **Host facts**: when the Supernote or its plugin host behaves in a way the SDK docs don't say,
  add it to `supernote-host-facts.md` in the same change.
- **Open work lives in one place: GitHub issues, for features and bugs.** A feature is an
  `enhancement` issue named after what the user gets, with its phase (`phase: exploration`,
  `requirements`, `ui design`, `tech design`, `build`, `test`, `release` - release meaning
  published); follow-ups of a released feature become a new feature with its own name, not a list
  on the old one. Its description opens with one or two plain sentences on when the feature is
  needed and what it lets the user do, then **Scope** and **Docs**; when it reaches the Test phase
  it gets a **Device test** section with the steps (a bug: **Steps to reproduce**, and **Status**
  saying whether it is confirmed). Related features can be sub-issues of an `epic` issue. Issues
  are written in English. A bug is a `bug` issue with `severity: high|medium|low`. Important
  technical debt that can't be fixed right away is a `tech-debt` issue (`code quality` when it
  changes code). Small chores are done at once, not filed; device tests and release steps are no
  issues. A release's planned work has its milestone. The issue's phase is updated when it
  changes, and the issue is closed when the work is done (`Fixes #n` in the commit). Issues are
  never text in the repository's documents.

## 6. Checks and tests

- **`npm run check`** writes the build info, checks the help pictures, runs the script tests,
  then the type check, ESLint and Jest. It passes with zero errors and zero warnings after every
  step and before every commit.
- **CI** (`.github/workflows/check.yml`) runs `npm run check` on every push to a branch and on
  every pull request, then builds the `.snplg` of the push (`RELEASING.md` §4). A red run is fixed
  before anything else on that branch; a red `main` can't be released.
- **Jest tests** live in `__tests__/`. New pure logic gets tests, including edge cases; a fixed bug
  gets a test that would have caught it, where its cause is testable without the device.
- **On the device**, for every change that touches UI, notes, files or device APIs: take the CI
  build of the push (or build with `./buildPlugin.ps1`), install it over the previous build, test the changed flow and the actions
  next to it. Test on a copy of a note, never on an important one.
- A change is only reported as done when the checks passed - and the report says what was
  verified off-device and what still needs a device test.

## 7. Definition of done - checklist for every change

- [ ] The work has its GitHub issue (unless it is a small chore), and commits name it - §1
- [ ] Requirements/design agreed (features) or root cause found (bugs) - §1
- [ ] Meets the quality standards (`QUALITY-STANDARDS.md` §9) - every design has its "Quality" section
- [ ] Fits the product principles - §2
- [ ] Architecture rules kept - §3
- [ ] UI and logging rules kept - §4
- [ ] CHANGELOG `[Unreleased]`, README, dev docs, host facts updated as needed - §5
- [ ] `npm run check` passes with zero warnings; new logic has tests - §6
- [ ] Device test done, or explicitly listed as still open - §6
- [ ] The issue of the feature or bug has a **Device test** section (numbered steps, expected
      results after `->`); every commit with an effect on the device ends with a "Device test:"
      block that names the issue (`Device test: #12`), holds the steps when there is no issue, or
      says `Device test: none - <reason>` (format: `RELEASING.md` §3)
- [ ] Ideas found on the way are issues, not half-built; touched issues have their phase label updated - §1, §5
- [ ] Step-by-step guide for Tilman given - §9

## 8. Release checklist

The release steps themselves are in `RELEASING.md` §5 (`scripts/release.ps1`). Before a release:

- [ ] Everything since the last release meets §7; no open "still needs device test" items, or
      they are consciously accepted and named.
- [ ] **Version**: patch = fixes only; minor = new features or changed behavior (SemVer 0.x).
- [ ] **CHANGELOG** `[Unreleased]` read once more as a user: complete and correct. It becomes the
      release notes.
- [ ] **README** feature list still true.
- [ ] **Logging**: no debug-only noise left in hot paths; no more user text logged than needed.
- [ ] CI is green on `main` for the commit to release (checks and build); `release.ps1` checks it
      and runs `npm run check` once more on the release commit.
- [ ] For a minor release: a beta was tested (`RELEASING.md` §4 "Betas"), or consciously skipped.
- [ ] Device check (`RELEASING.md` §6): install **over the previous release**, every toolbar
      entry opens, the changed flows work, the plugin list shows the new version.
- [ ] After publishing: the release page has the text and the `.snplg`; the next version is set.

## 9. Step-by-step guide after every change

Merges, installs and releases run on Tilman's side. A cloud session commits and pushes to the release
branch it works on (§1.6), or to `main` for a small change; CI then checks and builds every push (`RELEASING.md` §4). At the end of every
change, build or release, Claude gives a short, numbered, copy-paste-ready guide (PowerShell,
repository root): where we are (branch, what was verified, what still needs the device), where
the build is (the CI run's artifact, or a local `./buildPlugin.ps1`) and what to test, whether
the branch is ready to merge, and whether a release is advisable now. When Claude can't push, the
commits come as files in `build/` (ignored by git): a message with a body (and so every "Device
test:" block) to commit with `git commit -F build\<file>`.

## 10. Keeping this policy alive

- When a rule turns out wrong or a new kind of mistake happens, update this document in the same
  change that fixes it, so it doesn't happen twice.
- `CLAUDE.md` in the repository root points here; keep it short and in sync.
