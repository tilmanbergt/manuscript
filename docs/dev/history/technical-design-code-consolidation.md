# Technical design: Code consolidation (packages 1 and 2)

Status: **approved 2026-12-09; packages 1 and 2 built** (`feature/consolidation-housekeeping`, `feature/consolidation-unify` on top of it). Analysis: `claude/analysis-code-consolidation.md`.
Decisions: `claude/analysis-code-consolidation-decisions.md` (names approved as proposed).
Basis: `main` 485c676 with the three open branches merged (`feature/title-takeover`,
`feature/place-here-pin`, `feature/help-update`); checked locally, conflicts only in
`CHANGELOG.md` and `markHelp.ts` `REVIEW_HELP`.

## 1. Requirements as decided

- **Package 1 (housekeeping):** behaviour unchanged, except the one documented save rule (§3.3).
- **Package 2 (unify behaviour):** B1 lasso actions use the preview; B2 "Continuous text" import
  removed, one reader for every import; B3 one set of mark names; B4 `TextChoices` replaces
  `Segmented` everywhere.
- **Package 3 (later, soon):** C1 one page-rewrite routine for Outline Apply and Clean up, C2 the
  review works on pass 2's marks directly. Not in this design. C2 gets its own design before the
  reading mode (`claude/requirements-page-review.md`), which builds on it.
- Goal of every step: less code, one place per rule, nothing the user relies on lost.

## 2. Branches and order

| Step | Branch | Content | Visible? |
|---|---|---|---|
| 0 | `main` | Merge the three open branches (Tilman). | – |
| 1 | `feature/consolidation-housekeeping` from `main` after step 0 | A1–A7, one commit each | Save rule only |
| 2 | `feature/consolidation-unify` from step 1 | B1–B4, one commit each | Yes |

Each commit passes `npm run check` and ends with a "Device test:" block. Step 2 can be reviewed
and tested alone but merges after step 1. Both merge into `main` only **after 0.3.0 is
released** (§8), because `main` must stay releasable for 0.3.0.

## 3. Package 1 – housekeeping

### 3.1 A1 Geometry (`domain/geometry.ts`)

New, with tests in `__tests__/domain/geometry.test.ts`:

- `boundsOfPoints(points: Point[]): Rect | null`
- `boundsOfFlat(flat: number[]): Rect | null` (x, y pairs)
- `boundsOfFlatLists(lists: number[][]): Rect | null`
- `unionRects(rects: Rect[]): Rect | null`

All four are loops, not `Math.min(...array)`. The spread fails on very long point lists, and
`toDecide.boundsOfFlat` gives an `Infinity` rect for an empty list.

Replaced:
- `markStroke.boundsOf`, `markStroke.unionRect` (two rects → `unionRects([a, b])`)
- `penEditTags.boundsOfPoints`; `handwritingBounds` keeps its filter of empty rects and its
  fallback, and uses `unionRects`
- `toDecide.union`, `toDecide.boundsOfFlat` (callers that need a rect keep their own fallback)
- `noteRows.union`, `penEditReview.unionRects`, `sidemarkWrite.boundsOfFlatPoints`,
  `lassoRead.pointBounds`
- `place/strike.overlaps` → `rectsOverlap`, `place/here.overlapX` → `rectOverlapWidth`
- `exportClassification.rectContainsPoint` → `pointInRect`

Each replaced function first gets a test with its current answers (empty, one point,
touching rects); the new helper must give the same answers. Where two answers differ
(inclusive vs exclusive edges), the call site keeps its meaning with a named wrapper and a
comment.

### 3.2 A2 Device paths (`domain/devicePath.ts`, new)

- `fileName(path)`, `folderOf(path)`, `joinPath(...parts)` (only `/`, no doubled slashes)
- `withoutExtension(name)`, `shownFolder(path)` (without `/storage/emulated/0/`, for screens)

`userMessage.fileNameOf` becomes a re-export of `fileName`, so its callers stay unchanged.
Replaced in `urlImport`, `fontChoices`, `sourceStore`, `jsonFile`, `fileSelector`,
`importSettings`, `sourceRecord`, `fontPaths`, `reportSections` and `ImportScreen`.
`DEVELOPMENT-POLICY.md` §3 "Device paths" names the module.

### 3.3 A3 Supernote access

**Saving.** One test, `saveSucceeded(response)`, in `supernote/sdkResult.ts`:
- It is false when `success` isn't true, or when `result === false` (the SDK documents `result`
  as "true = saved, false = save failed").
- A missing `result` counts as saved and logs `[SdkResult] save: no result` once per session.

Both functions live in `noteElements.ts`:
- `saveNote(reason)` throws "Could not save the note before {reason}." It replaces
  `saveCurrentNoteForConsistency` and `noteTextInsertion.saveCurrentNote`.
- `trySaveNote(): Promise<boolean>` never throws. It replaces `penEditElements.saveCurrentNote`
  on the tagging path, which must not stop.

`supernote-host-facts.md` gets the line about `result: false`.

What changes: the flows on `noteElements` (marker Apply, Outline Apply, Clean up, Drop, block
status, titles, cheat sheet) stop on `result: false`, where they used to go on. Nothing else
changes.

**Releasing elements.** The SDK has two ways, and both stay, in one file, `supernote/sdkElements.ts`:
- `recycleElements(elements)` (`element.recycle()`, for elements read with the file API)
- `recycleByUuid(elements)` (`PluginCommAPI.recycleElement`, for created and lasso elements)

The copy in `noteTextInsertion` and the inline loops in `lassoRead` and `sidemarkWrite` go.
`actions/sidemarkWrite.recycleLasso` calls `recycleByUuid`, so `actions/` no longer imports the
SDK for this.

**Reading the current note.** All in `noteElements.ts`:
- `readCurrentNote(): {notePath, page}` (throws) is the base.
- `readCurrentNotePath()` (soft, from `penUpStrokeRead`) moves here.
- `readNoteInfo()` = `readCurrentNote` + page count.
- `getCurrentNoteContext()` = `readCurrentNote` + `readPageContext`.
- `getPageContext()` = `getCurrentNoteContext` + lasso elements.
- `getCurrentPageElementsContext` is unused and goes.
- `exportNoteContext.refreshExportNoteContext` uses `readCurrentNote` and keeps its tolerant
  page count.

**Page reads.** `readPageElements(notePath, page, message?)`: the default message is
"Could not read page {page + 1}." That removes the 25 repeated messages.

**Scan.** `textboxScan` reads through the supernote layer:
- `readPageElements` for the elements
- a new `readTitleRects(notePath, page)` in `supernote/noteTitles.ts` (`getTitles` → `Rect[]`,
  `titleRect`, empty list when unavailable)

It now **recycles** each page's elements after reading them. `actions/` then has no
`PluginFileAPI` import. ESLint gets a `no-restricted-imports` rule for `sn-plugin-lib` in
`actions/`, except for types.

**Casts.** Inline `as {success?: …}` become `SdkResponse<T>`.

### 3.4 A4 Bounded logs (`domain/boundedLog.ts`, new)

`boundedLog<T>(size, keep: 'first' | 'newest')` with `add`, `entries`, `droppedCount` and `clear`.
- `diagnosticLog` and `perfLog` keep the first entries.
- `errorRing` and `penEditSyncLog` keep the newest.

Each keeps its own entry type and its extras (perf summary, error cutting) as a thin wrapper.
Tests: the existing four suites, plus one suite for `boundedLog`.

### 3.5 A5 Storage

- **`storage/pluginFiles.ts` (new):** `pluginPath(...segments)` with the folder looked up once
  and an error when it is missing. Used by `backupFile`, `blockStatusStore`, `cheatSheetFile`,
  `housekeepingStore`, `ignoredMarks`, `penEditStore`, `settingsFile`, `sourceStore` and
  `tagStepLogFile`.
- **Atomic writes.** `settingsFile` and `backupFile` write through `writeTextAtomic`, as every
  other plugin JSON does.
- **`exportFile.writeExportFile(name, data, encoding)`:** temporary file, copy into EXPORT,
  delete the temporary file. Used by `writeJsonExportFile`, `docxExport` and `cheatSheetFile`.

### 3.6 A6 Paging

`FilesSection` and `FolderSetupScreen` use `PagedSection`, with rows by height and arrows only
when there is more. `CleanupSection`'s ‹ › chooses a file and is not a pager, so it stays.
`ChangeSide`'s ‹ › is handled by the reading mode (D9 there).

### 3.7 A7 Small items

- `domain/store.ts` `createStore<T>(initial)` with `get`, `set` and `subscribe`. It replaces
  the two hand-written stores in `penEditTag.ts`.
- `ui/useBusyAction.ts` `useBusyAction()` returns `{busy, status, setStatus, run(fn, {fallback,
  onDone})}`. It sets busy, catches, shows `userMessage(error, fallback)` and clears busy. It
  is used only where a hook has exactly this pattern (expected: `useTextboxTools`,
  `useExportScan`, `useUrlImport`, `useTextImport`, `useLinkedFiles`). No hook is bent to fit.

## 4. Package 2 – unify behaviour

### 4.1 B1 Lasso textbox actions

`runTextboxAction` reads the lasso and page once (`getPageContext`), builds
`buildActionPreview(lasso)` from that read, and then:
- `reasons[action]` set → error "Can't {label}: {reason}." (`ACTION_LABELS`). This is the same
  wording as the greyed reason on the screen.
- `clean` and `unwrap` use `afterBlocksByAction[action][0]`.
- `split` and `splitParagraphs` measure `afterBlocksByAction[action]` instead of splitting again.
- `join` measures `afterBlocksByAction.join[0]`.

Gone: the five count checks, the second `ensureClearlyOrderedColumn`, and the clean and unwrap
computations. Kept: the backup, the fit and collision checks, and writing. Tests: the preview
tests already cover the reasons; new tests cover the message format.

### 4.2 B2 One import

**Removed:**
- the setting `structure.layoutMode` and its "Layout" choice
- `structure.detectMarkdownHeadings`
- `settings.fontSize`; the paragraph size is only `structure.paragraph.fontSize`, so
  `withParagraphFontSize` goes
- `domain/textPagination.ts`, `paginationCore.splitLargeTextBlock`, `wrapContinuousChunks`,
  `emptyBlockSummaryForContinuousMode`
- `importParsing`'s own reader (`parseTextboxImportBlocks`, `parseHeading`,
  `splitImportParagraphs`) and their tests

`settingsModel` ignores the old keys, so existing `settings.json` files read without errors.

**One reader.** Every import reads the file with `parseSourceBlocks` and turns the blocks with
`sourceImportBlocks(blocks, structure, file?, {plain})`:
- **Linked** (`plain: false`): as today, with protected blocks as placeholders.
- **Unlinked** (`plain: true`): a protected block becomes an ordinary paragraph with the block's
  **original text** (`original.slice(start, end)`), not a placeholder. There is no record and no
  write-back.

The import screen shows "Link to file (write changes back)" always, except for Add a file and
Whole folder, which are always linked. `importParsing.ts` keeps `summarizeTextboxImportBlocks`
and `sourceImportBlocks`, and `importPlan` the rest.

**Differences for an unlinked import, as before for a linked one:**
- With *Blank line between*, a paragraph ends at a blank line; lines in between stay one paragraph
  with their line breaks. *Each line* is the choice below.
- Front matter (`---` … `---` at the top) is not put on the page.
- List items keep their lines.

**Paragraphs (decided 2026-12-09).** One choice remains, for linked and unlinked imports alike:
**Paragraphs: Blank line between · Each line** (`TextChoices`, default Blank line between). It is
an option of the reader, `parseSourceBlocks(text, {lines: 'blank' | 'each'})`:
- With *Each line*, every non-empty text line is its own paragraph; blank lines are skipped.
- Headings, lists, and protected blocks (code fences, tables, front matter, …) are found first
  and keep their own extent in both modes, so a table never falls apart into rows.
- A linked import stores the choice in its link record (file or folder). The write-back uses it:
  between two blocks that were neighbours in the file, the original text between them stays (as
  now); a new or moved block is separated by one line break in *Each line*, by a blank line
  otherwise, so the file keeps its style.
- The import preview's header counts paragraphs, so "1 paragraph" for a long file shows at once
  that the other choice fits. No automatic guessing.
- Tests: both modes over the same file; a table and a list in *Each line*; a write-back round trip
  byte-identical in both modes; a new paragraph in a linked *Each line* file.

### 4.3 B3 One set of mark names

**`domain/marks/markNames.ts` (new):**
- `MARK_NAME: Record<MarkKind, string>`, the name of each kind of mark:
  - Delete, Replace, Delete exactly, Replace exactly, One letter, Insert, Paragraph break (step
    and sideways), Add space, Swap, Close up, Punctuation
  - for `toDecide`: Join for the two-arc reading, and "Text without a mark" and "Unclear
    strokes" for the items without a reading
- `changeLabel(operation)` moves here from `markerHunks`, with the labels:
  - Delete, Replace N, Insert N, New paragraph N
  - Delete letter / Replace letter N (slash)
  - Paragraph break, Add space, Swap, Close up
  - Join lines / Join paragraphs
  - Insert "," or "Punctuation" (punct)

**`markHelp`:**

| Entry id | Name |
|---|---|
| `delete-letters` | Delete exactly |
| `space` | Add space |
| `close-up-wrap` | Join |
| `paragraph-step` | Paragraph break at a word |
| `paragraph-sideways` | Paragraph break between lines |

The other names stay. Ids and image files stay, so no new pictures are needed. The README table
follows; `readmeMarks.test` checks it.

**Who reads the names:**
- `toDecide.KIND_NAMES` goes; `unclearSummary` uses `MARK_NAME`.
- The summaries in `drafts` use `MARK_NAME` or `changeLabel`.
- A new test makes sure that every `MarkKind` has a name, and that each help entry's name
  starts with the `MARK_NAME` of the kinds it shows.

### 4.4 B4 TextChoices everywhere

`Segmented` is replaced by `TextChoices` in:
- `ImportScreen` (This file · Whole folder; after B2 the other two choices are gone)
- `FolderSetupScreen` (2×)
- `FilesSection`
- `ExportScreen` (scope: This page · Whole note · Pages, in a row)
- `ExportSettings` (Any · Yes · No, `size="small"`)

Then `ui/Segmented.tsx` is deleted. `ChipRow` stays for the page strip and `CountTabs` for tabs.
`design-overview.md` §2 lists the controls with one line each on when to use them.

## 5. Files (summary)

| | Files |
|---|---|
| New | `domain/devicePath.ts`, `domain/boundedLog.ts`, `domain/store.ts`, `domain/marks/markNames.ts`, `storage/pluginFiles.ts`, `ui/useBusyAction.ts` |
| Deleted | `domain/textPagination.ts`, `ui/Segmented.tsx`, `supernote/exportNoteContext.ts` (into `noteElements`), and their tests |
| Most changed | `supernote/noteElements.ts`, `sdkResult.ts`, `sdkElements.ts`, `noteTextInsertion.ts`, `penEditElements.ts`, `actions/textboxScan.ts`, `textboxEdits.ts`, `textImport.ts`, `domain/importParsing.ts`, `importSettings.ts`, `settingsModel.ts`, `markHelp.ts`, `markerHunks.ts`, `marks/toDecide.ts`, `marks/drafts.ts`, the import, export and files screens |

Expected result: about 900–1,100 lines less in `src/`, two import settings and one UI
control less.

## 6. Test plan

**Jest.**
- Package 1 keeps every existing test green unchanged, except for moved imports.
- New tests for geometry, devicePath, boundedLog, store, `saveSucceeded` (success without
  result, `result: false`, `success: false`), the B1 message format, the unlinked import with
  `plain` (a table comes in as text), and the mark names.
- Tests of deleted code go with it.

**Device test, package 1** (short, behaviour unchanged):
1. Tag Insertion or Replacement: the number appears.
2. Open the Review and apply edits on one page.
3. Outline: move a paragraph, then Apply.
4. Clean up layout for one file.
5. Import a text file linked and unlinked; Export DOCX.
6. Use Split and Join in the lasso panel.
7. Put the cheat sheet on a page.
8. Write Diagnostic Data: the file is in EXPORT.
9. Change a setting, close and reopen Manuscript: the setting is kept.

**Device test, package 2:**
1. Lasso panel: Split on one sentence shows "Can't split: only one sentence".
2. Import an Obsidian file with a table, unlinked: the table comes in as text.
3. Import screen: no Layout choice, no separator choice; Link to file is there.
4. Help names; To decide and Review labels for a two-arc join and a step mark.
5. Text choices on the Import, Export and Files screens.

## 7. Docs and changelog

- **CHANGELOG `[Unreleased]`, package 1, Fixed:** "Saving the note now stops an apply when NOTE
  reports that the save failed."
- **CHANGELOG, package 2:**
  - Changed: one name per mark in the help, To decide and the Review.
  - Changed: an import always makes one textbox per paragraph; tables and code come in as text
    when the file isn't linked.
  - Changed: lighter choices on the Import, Export and Files screens.
  - Removed: "Continuous text". "Paragraphs: Blank line between · Each line" now applies to linked files too.
- **Living docs:**
  - `design-overview.md`: layers, the import, the controls
  - `DEVELOPMENT-POLICY.md` §3: devicePath, and SDK calls only in `supernote/` (now enforced by
    ESLint)
  - `supernote-host-facts.md`: saving
  - README: marks table, import options
- This design goes to `docs/dev/history/technical-design-code-consolidation.md` with an
  "As built" section at the end.

## 8. Versions (decided 2026-12-09)

- **0.3.0** = `main` after the merges of `feature/title-takeover`, `feature/place-here-pin`,
  `feature/help-update` and `feature/icons` (all device-tested, merged 2026-12-09). The
  consolidation is not in it.
- **0.4.0 = refactoring, then the page review**, in this order:
  1. Package 1 (`feature/consolidation-housekeeping`)
  2. Package 2 (`feature/consolidation-unify`)
  3. Package 3: C1 one page-rewrite routine and C2 the review on pass 2's marks (own design).
     The page review needs C2: each paragraph's result after Apply straight from the marks.
  4. The page review (`claude/requirements-page-review.md`, `claude/technical-design-page-review.md`),
     checked against the code after C2.
- **Later (0.5.0):** Export as text with one Export screen (`claude/requirements-text-export.md`),
  then comments as text.

## 9. Open points

- **Q1:** decided: *Each line* stays as a reader option (§4.2).
- **Q2 (to measure, not to decide):** do the A5 atomic settings writes or the A3 recycle in the
  scan change any timing? Compare the perf log before and after in the device test.

## 10. As built – package 1

Branch `feature/consolidation-housekeeping`, one commit per item after "Set next version 0.4.0".
`src/` is about 200 lines shorter (909 added, 1,113 removed); 22 new tests.

As designed, with these differences:

- **A1:** `place/strike` keeps its meaning "shares an area" (a flat strike resting on a textbox's
  edge doesn't count) through `intersectionRect(…) !== null`, not `rectsOverlap`, which counts a
  shared edge. `place/here` uses `rectOverlapWidth`; it differs from the old `overlapX` only for a
  textbox of width 0. `toDecide`'s bounds of an all-empty stroke list is null instead of an
  `Infinity` rect. `exportClassification.rectContainsPoint` no longer existed.
- **A2:** `fontPaths.fontFileName` keeps "" for a folder path (ends with `/`), which its tests
  require; `fileName` gives the folder's name there. Beyond the listed files, `textImport`,
  `folderLink`, `linkedFiles`, `importFile`, `noteLinks`, `exportRulesCheck`, `problemReport`,
  `FolderSetupScreen` and `useLinkedFiles` use the module too. `sourceRecord.copyPath` keeps its
  own split, since its answer for a file right under `/` would change.
- **A3:** `readPageElements` returns `[]` when the host answers success without a list, as the
  scan did. The edit-marker Apply and Drop now say "Could not read page N." (1-based) like every
  other read. The text insertion's saves follow `saveSucceeded` too, so an answer without
  `result` no longer stops an import. `refreshExportNoteContext` keeps its name and moves into
  `noteElements.ts`. ESLint refuses value imports from `sn-plugin-lib` in `actions/` with a
  `no-restricted-syntax` rule (type imports pass); `urlImport` gets the EXPORT folder from
  `storage/exportFile.exportFolderPath`.
- **A5:** `sourceFile.writeTextToExport` keeps its own write, since it checks that the file reads
  back.
- **A6:** the Files list's box is as high as its rows, at most four, so a note with two files
  doesn't get an empty box.
- **A7:** `useBusyAction.run(progress, work, {fallback, log, onDone, errorText})`; `useUrlImport`
  doesn't use it (abort and unmount checks).

Q2 (timing of the atomic settings writes and the scan's recycle) is still to be measured in the
device test: compare the perf log of an Outline scan before and after.

## 11. As built – package 2

Branch `feature/consolidation-unify`, on top of package 1, one commit per item. `src/` is about
550 lines shorter (328 added, 884 removed); both packages together about 760.

As designed, with these differences:

- **B1:** the actions read the page once (`getPageContext`) and build the preview from it; the
  inserts of Join and of the stacking actions come from `buildJoinInsert` and
  `buildStackedInserts`. Split Paragraphs' message said "Joined"; it now says how many textboxes
  it made.
- **B2:** the record and the folder link keep `lines: 'each'` only when it differs from the
  default; write-back joins paragraphs with one line break then. `textPagination.ts` is gone with
  Continuous text.
- **B3:** `MARK_NAME` has one entry per `MarkKind`; Join, text without a mark and unclear strokes
  are constants beside it, since they are no kind of reading. To tell a slash and a line-wrap
  close-up apart, the operation carries `letter` and `closeUp.wrap`. Tagged text without a mark
  keeps its number in the row ("Text 3 without a mark"). Strike with two lines and a circle is
  "Replace exactly" in To decide; the review keeps "Replace N" for it.
- **B4:** Export's third choice stays "Page range" (the caption above is already "Pages"); the page
  count moved into "Whole note (N)", since a dot inside a label reads like a separator.
  `TextChoices` takes an `accessibilityLabel` for a group without a caption.

