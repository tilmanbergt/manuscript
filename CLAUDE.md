# Working on Manuscript

Manuscript (formerly Textbox Tools; the lasso panel keeps that name) is a Supernote NOTE plugin (React Native +
`sn-plugin-lib`, two small native Kotlin modules) for editing textboxes inside notes: split, join,
clean up, handwritten edit markers, text import and DOCX export. Its identity never changes:
pluginID `wkx45auazdre2crs`, pluginKey `textboxHelper`. A new pluginID would install as a
second plugin next to the old one.

**Before any change, read and follow `docs/dev/DEVELOPMENT-POLICY.md` and
`docs/dev/QUALITY-STANDARDS.md`.** Nothing is built on a report, question or suggestion alone:
propose, then wait for Tilman's go. Every feature, bugfix
and release ends with its checklists (§7 for changes, §8 for releases).

Short version:

- Serious work starts from a GitHub issue: every feature (from requirements on), every bug, and
  tech debt that isn't fixed at once. Only early explorations, small chores and release steps
  go without one. Commits and PRs name the issue (`Fixes #12`, `Refs #12`).
- Features: clarify requirements, then a technical design in `docs/dev/history/`, then implement.
  Bugs: exact failure, then root cause, then a test that fails for it, then the fix.
- The user's text is never lost: every action that changes a note shows a preview first; with
  Create a backup before changes on (Settings, off by default) it writes a backup through
  `backupBeforeChange` before it touches the page.
- Paths on the device are joined with `/` only (`docs/dev/supernote-host-facts.md`).
- Code lives in layers (`domain/`, `utils/`, `supernote/`, `storage/`, `actions/`, `ui/`,
  `screens/`); ESLint enforces the imports. New pure logic goes into `src/domain/` without React
  Native or SDK imports and gets Jest tests in `__tests__/domain/`.
- Comments say what and why, never when: no dates, no change history. New files stay ≤ 1,000
  lines.
- Living docs (`docs/dev/README.md` lists them) describe the current state only; open work
  (features, bugs, technical debt, device tests) is a GitHub issue, never text in repo docs.
- User-visible change = a line under `## [Unreleased]` in `CHANGELOG.md`, in the same change.
- `npm run check` (build info, script tests, type check, ESLint, Jest) passes with zero errors
  and zero warnings after every step. CI runs it again on every push and builds the `.snplg`;
  that build (or `./buildPlugin.ps1`) is what gets device-tested.
- `main` is always releasable. One branch per release or larger feature (`release/<version>`;
  0.5.0 is `feature/page-workspace`): every session commits directly there, no own branch, no
  own PR; pull/rebase before each push. One PR per release branch, merged with `--no-ff` (a
  merge commit, never squash). Small doc/chore changes go straight to `main`; urgent fixes on a
  `hotfix/` branch (`DEVELOPMENT-POLICY.md` §1.6, `RELEASING.md` §2). Releases only via
  `scripts/release.ps1` from `main`, betas via Actions → beta (`docs/dev/RELEASING.md`,
  `docs/dev/GITHUB-GUIDE.md`).
- Device test steps live in the issue (section "Device test"); every commit with an effect on the
  device ends with a "Device test:" block naming it (`Device test: #12`), or with the steps when
  there is no issue. CI lists the issues and blocks in the build's `TESTING.md`.
- **End every change, build or release with a short, numbered, copy-paste-ready guide for
  Tilman**: where the build is (CI run or local build) and what to test on the device, whether
  the branch is ready to merge, whether a release is advisable (`DEVELOPMENT-POLICY.md` §9).
- Code review rules: `AGENTS.md` `## Review guidelines`. Architecture: `docs/dev/design-overview.md`.
  Build and code tour: `docs/dev/README.md`.
