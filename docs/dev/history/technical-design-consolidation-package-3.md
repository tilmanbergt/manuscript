# Technical design: consolidation package 3 (C1 page rewrite, C2 Review on pass 2's marks)

Status: **approved 2026-12-10** (D1–D3 in §9); **C1 built** (§10), **C2 built** (§11). Issue #5. Builds on `feature/page-workspace`
(PR #78, 8c80f9f) and the fixes designed in `technical-design-page-workspace-fixes.md` (#84).
Packages 1 and 2: `technical-design-code-consolidation.md` (built, in `main`).

This design replaces the short sketch of C1 and C2 in `claude/analysis-code-consolidation.md` with
what the code on the page-view branches needs now. No user-visible change: both parts change how
the code is built, not what it does.

## 1. Requirements as decided

- C1 and C2 are pure restructuring: what the user sees and what lands on the page stay the same.
  The golden records of the review (`__tests__/marks/golden/`) and the page view's contract tests
  (`pageViewModel.test.ts`) are the proof.
- C2 is no longer needed by the page view (`technical-design-page-review.md` §9): its goal is fewer
  places per mark, and room below the 1,000-line limit for `markerAssembly`.
- Both follow `QUALITY-STANDARDS.md`: reuse, no dead code, one source of truth per fact.

## 2. Current state (on `feature/page-workspace`)

### 2.1 Rewriting pages (C1)

| File | Lines | Used by |
|---|---|---|
| `actions/outlineApply.ts` | 444 | `useOutline.apply` for heading levels (paragraph panel); moves, Set aside and Delete are still planned there but no screen offers them since the Outline tab went (#77) |
| `actions/cleanupApply.ts` | 449 | `useOutline.apply` for Clean up layout (Settings → Layout) |
| `actions/markerApply.ts` | 363 | Apply page / Apply all in the Review |

`applyOutlinePlan` and `applyCleanup` run the same sequence: save → read the touched pages → find
each block's textbox again by number and text (refuse if it changed) → take over NOTE titles →
backup (`createOutlineBackupPayload`) → insert/append pages → remember the new pages → per page
modify, then delete (with the title takeover's leftovers) → insert new textboxes → (Clean up:
remove empty pages) → `syncTitles` → recycle what was read. Copied word for word: the "find again"
loop, the backup call, the per-page modify/delete loop, the insert loop, `rememberNewPages`, the
recycle in `finally`. The check functions (`checkRebuild`, `checkCleanup`) share the blocker loop
(unread page, edits waiting, reading the page, title takeover count, handwriting).

Two findings on the way:

- **Unreachable code in Clean up.** `useOutline.change` makes a clean up stand alone (it replaces
  the plan, any other change replaces it). So `planned.aside` and `planned.deleted` are always
  empty in `checkCleanup`/`applyCleanup`: the Set-aside branch (divider, `layoutAside`, appended
  pages), the delete branch and the blocker "a change is planned outside this file" never run
  (about 50 lines). Had they run, the set-aside block's removal used the old page number after
  pages were inserted before it.
- **Moves, Set aside and Delete without a screen.** `useOutline.move/setAside/remove` and their
  paths in `outlineApply` are unused on the page-view branch until #77 brings them back on the page.

`markerApply` has a different shape (text changes measured in place, paragraphs pushed down,
pen-edit bookkeeping, backup *before* the save) and stays out of C1.

### 2.2 The Review's chain (C2)

```
pass 1 → pass 2: PageMark[]  ──drafts.ts──▶ OperationDraft {operation: RecognizedEditOperation, range}
caret insertions (penEditCaret) ──insertionDraft()──▶ OperationDraft      (markerPageAnalysis)
                                  gap insertions ──▶ InsertionDraft
MarkerPreviewBase {drafts, insertions, textboxes, toDecide, …}
  ──markerAssembly.assembleMarkerPreview (821 lines)──▶ EditMarkerPreview
        operations, hunks (markerHunks), results (markerDiff), newParagraphs, joins, applyPlan
```

What the page view and the panels read from it today:

| Field | Read by |
|---|---|
| `results`, `newParagraphs`, `joins`, `pageText`, `toDecide`, `base.notes` | `pageViewInputOf` (the page view's contract) |
| `operations[].kind`, `penStatus`, margin sign fields | `pageViewInputOf`, `marginSigns` |
| `operations[].edgeView`, `swap`, `closeUp`, `join` | `ChangePanel` (Adjust) |
| `hunks[].label` | `ChangePanel` title, Drop question |
| `hunks[].before/segments/after` | only `listChanged` (was the List, which is gone) |
| `operations[].summary/detail/words` | only `leftOutItem` (To decide) and the golden record |
| `applyPlan` | `markerApply`, `useReviewWrites` |

So `markerHunks.buildHunk`/`buildSwapHunk`, the join hunks and `newParagraphOrder` (about 200
lines over three files) only feed a comparison, and `summary`/`detail`/`words` are built for every
change but read for left-out ones. `markerAssembly` switches on the kind in one 500-line function;
`drafts.ts`, `markerHunks.changeMeta`, `marginSigns`, `markNames.changeLabel`,
`markerAssembly.isZeroLengthKind` and `closeUpConflicts` switch on it again. A new mark touches
`pass1`, `pass2`, `drafts`, `markerAssembly`, `markerHunks`, `marginSigns`, `markNames` and
`markerTypes`.

## 3. C1: one routine that rewrites pages

### 3.1 `actions/pageRewrite.ts` (new, about 180 lines)

```ts
/** A textbox the rewrite changes, as the plan read it. */
export type RewriteBlock = {key: string; page: number; numInPage: number; text: string};

export type PageRewrite = {
  /** For saveNote and the log. */
  reason: string;
  /** Pages read, backed up and changed, in the note's numbering before the rewrite. */
  pages: number[];
  blocks: RewriteBlock[];
  /** Pages added: before `at` (later pages move down) and at the end. */
  insert?: {at: number; count: number};
  append?: number;
  /** Builds the edits from the textboxes found again; page numbers after the inserts. */
  edits: (found: Map<string, TextElement>, now: Date) => RewriteEdits;
  /** Pages removed at the end (Clean up's empty pages). */
  remove?: number[];
  /** Pages whose titles are put right afterwards. */
  titles: (finalPageCount: number) => number[];
};

export type RewriteEdits = {
  /** Per page (old numbering): textboxes changed in place, textboxes removed. */
  pages: Map<number, {modify: Element[]; remove: number[]}>;
  /** Per page (new numbering): textboxes written new. */
  inserts: Map<number, StyledTextboxInsert[]>;
};

export async function rewritePages(notePath, pageCount, rewrite, onProgress): Promise<{backupPath: string}>;
```

`rewritePages` owns the sequence of §2.1 once: save, read, `findBlocksAgain` (the one place for
"a textbox changed since it was read", one message), title takeover, backup, insert/append,
`rememberNewPages` (moved here, one copy), the per-page modify/delete with the takeover's
`unwrittenMarked` and titles, the inserts in page order, the removals, `syncTitles` (a failure is
logged, as now), recycling in `finally`. The page shift of inserted pages
(`outlineLayout.shiftedPage`) is applied here, so a plan names old pages for its changes and new
pages for its inserts and never shifts on its own.

### 3.2 Checks share their reading

`actions/rewriteCheck.ts` (new, about 80 lines): `readTouchedPages(notePath, pages, review, onPage)`
runs the blocker loop once: unread page, edits waiting, reading the page, `planTakeover` count,
then hands each page's elements to the caller (`onPage`) for its own question (handwriting for a
rebuild; handwriting and other text for Clean up), recycling afterwards. `RebuildBlocker` and
`ReviewPages` move here from `outlineApply`.

### 3.3 What stays in the two files

- `outlineApply.ts`: `levelEdits`, `checkRebuild` (layout, levels, aside placements, divider,
  blockers through `readTouchedPages`), and `applyOutlinePlan` as "plan → `PageRewrite`" (levels,
  moves, set aside, delete, divider). About 260 lines.
- `cleanupApply.ts`: `checkCleanup` (range, groups, fitting, placements, removable pages) and
  `applyCleanup` as "plan → `PageRewrite`". The unreachable Set-aside and Delete branches and the
  "planned outside" blocker are removed (§2.1); Clean up stays a change on its own, as the screen
  already makes it. About 280 lines.

Together about 800 lines instead of 893, with one copy of every step; the gain is less in lines than
in "a textbox changed since it was read", the backup and the title takeover being done one way.

### 3.4 Moves, Set aside and Delete in the Outline plan

Out of scope (D1): C1 leaves them as they are in `outlinePlan` and `outlineApply` and only routes
them through `rewritePages`. Whether they stay for #77 or go is #86, outside the 0.5.0 milestone.

## 4. C2: the Review works on pass 2's marks

### 4.1 The target

```
pass 2: PageMark[]                 ─┐
caret insertions (inline, gap)     ─┴─▶ Change[]  (marks/changes.ts, one function per kind)
Change + pen texts + user choices ──▶ per-kind result (marks/kinds/*) ──▶ assemble.ts
                                       results, newParagraphs, joins, applyPlan, toDecide, changes
```

- **`Change`** (in `markerTypes.ts`) replaces `OperationDraft` and the input half of
  `RecognizedEditOperation`: `id`, `kind`, `uuid`/`numInPage` of its textbox, `lineIndex`, `range`,
  `strokes` (the mark's stroke numbers), `owner` (pen edit id, number, here), `uncertain`,
  `insertMode`, and the kind's own data (`swap`, `closeUp`, `punct`, `join`, `letter`). No
  `summary`, `detail`, `words`, `markerUuid`, `markerNumInPage`: nothing reads them for a change
  (§2.2); To decide's left-out rows get their name from `changeLabel` and their words from the
  range, as the page view shows them.
- **`ReviewChange`** (the output, replaces `RecognizedEditOperation` in `EditMarkerPreview`):
  a `Change` with what the assembly found: `penStatus`, `replacementText`, `edgeView`,
  `insideSwap`, and the kind data as chosen (punctuation picked, hyphen removed, capitals).
- **`marks/changes.ts`** (replaces `drafts.ts`, about 170 lines): `changeOf(mark: PageMark)` and
  `changeOfInsertion(inline)` (moved from `markerPageAnalysis.insertionDraft`). Gap insertions keep
  their own `InsertionDraft` (they are not in a textbox), and get the kind `newParagraph`.

### 4.2 One catalogue of kinds

`domain/marks/kinds/` with one module per family and an index:

| Module | Kinds | What it holds (moved from) |
|---|---|---|
| `textRange.ts` | delete, replace (strike, exact, loop, slash) | the plain and pen-text branches (`markerAssembly`) |
| `insert.ts` | insert, newParagraph | caret insertion text, the new paragraph draft (`markerAssembly`) |
| `split.ts` | split | the split sign (`markerAssembly`) |
| `space.ts`, `punct.ts`, `closeUp.ts` | space, punct, closeUp | their branches and `closeUpConflicts` (`markerAssembly`) |
| `swap.ts` | swap | the swap composition loop (`markerAssembly`, uses `swapText.composeSwap`) |
| `join.ts` | join | the join loop (`markerAssembly`, uses `paragraphJoin`) |
| `index.ts` | all | `KINDS: Record<ChangeKind, KindInfo>`: `label(change)` (from `markNames.changeLabel`), `sign(change)` (from `pageView/marginSigns`), `zeroLength`, `resolve` |

Each `resolve(change, context)` returns the change's result: the ranges to show and to apply, its
`ReviewChange`, and either "waiting" (pen text not ready) or "left out" with the reason. Swap and
join run after the others, as now, because they need the other changes' ranges and texts.
`MARK_NAME` stays in `markNames.ts` (help, To decide); `changeLabel` and `marginSignOf` become thin
calls into the catalogue, so their callers don't change.

### 4.3 `markerAssembly.ts` becomes `assemble.ts`

The orchestration only, about 300 lines: shift the edges (`shiftedRanges`), resolve each change by
its kind, compose swaps, apply joins, build `results` (`markerDiff.buildParagraphResult`),
`newParagraphs`, `joins`, the `applyPlan`, To decide with the left-out changes, and the changes in
reading order (textbox order, then place: the one ordering left from the hunk list).

### 4.4 What goes

- `markerHunks.ts` (`buildHunk`, `buildSwapHunk`, `changeMeta`, `changeLabel` re-export) and the
  `ChangeHunk` type; `EditMarkerPreview.hunks`. `firstWords`/`lastWords` move to `markerText.ts`
  (`notes/noteRows.ts` uses `firstWords`).
- The join hunks and `newParagraphOrder` in the assembly.
- `drafts.ts`, `OperationDraft`, `MarkerPreviewBase.drafts` (becomes `changes`).
- `formatOperationSnippet` for changes (kept only where To decide needs a snippet).
- `listChanged` compares `results`, the changes' kinds and labels, To decide and the notes,
  instead of the hunks.

### 4.5 What stays the same (the contracts)

- **Page view:** `pageViewInputOf` returns the same `PageViewData`; `pageViewModel.test.ts` and
  `pageViewInput` tests stay unchanged.
- **Apply:** `EditMarkerApplyPlan` keeps `textMutations`, `insertions`, `penEditIds`,
  `recognizedMarkerNums`; `operations` becomes `changes: ReviewChange[]` (only counted).
  `markerApply.ts` and the backup payload (counts and texts only) don't change.
- **Kept choices:** `reviewChoiceKeys.choiceKeyOf` reads the same five fields from a `Change`, so a
  user's Adjust, capitals and punctuation choices survive a new reading as now (and as F5 relies
  on). Pen edits keep their edges in the pen-edit store; no stored format changes. The page cache
  (`manuscriptCache`) lives in plugin memory only.
- **Drop:** `dropItemOfOperation` takes a `ReviewChange` (same fields: pen edit id, stroke numbers).

## 5. Steps

One commit each, `npm run check` green, goldens unchanged unless the step says so.

**C1 (on the 0.5.0 release branch, after the page workspace is merged into `main`; `DEVELOPMENT-POLICY.md` §1.6)**

1. `rewriteCheck.ts`: the shared blocker loop; both checks use it. Tests: blockers for unread, edits
   waiting, handwriting (fake host, as `golden/host.ts`).
2. `pageRewrite.ts`: the shared sequence; `applyOutlinePlan` uses it. Tests: a rewrite with an
   insert before, an append, a changed textbox refused, titles synced, everything recycled.
3. `applyCleanup` uses it; the unreachable Set-aside and Delete branches go (D2).

**C2 (same release branch, after C1; #84's fixes, which change the same hooks,
are in `main` by then)**

1. **Golden record on the contract:** `golden.test.ts` records each change's kind, label, textbox,
   line, place, strokes, pen edit and kind data, the results' text, `newParagraphs`, `joins` and
   the apply plan, but no longer `summary`, `detail` and `words`. Regenerated once on today's code;
   from here on every step keeps them byte for byte.
2. **Hunks go:** `ChangePanel` and the Drop question name a change with `changeLabel`;
   `listChanged` compares results; `markerHunks.ts` and the join hunks go.
3. **`Change`** replaces `OperationDraft`: `changes.ts` replaces `drafts.ts`, `insertionDraft` moves
   there, `MarkerPreviewBase.changes`; `decide.ts` produces changes.
4. **Catalogue:** `marks/kinds/` with the families of §4.2, one commit for the simple kinds (text
   range, split, space, punct, close-up), one for insert/new paragraph, one for swap and join;
   `assemble.ts` replaces `markerAssembly.ts`.
5. **`ReviewChange`** replaces `RecognizedEditOperation` in the preview, the panels and Drop; the
   unused fields go.
6. As built, CHANGELOG nothing (no visible change), design-overview and dev README updated.

## 6. Files (summary)

| New | Changed | Deleted |
|---|---|---|
| `actions/pageRewrite.ts`, `actions/rewriteCheck.ts`, `domain/marks/changes.ts`, `domain/marks/kinds/*.ts` (8), `domain/marks/assemble.ts` | `outlineApply.ts`, `cleanupApply.ts`, `markerTypes.ts`, `markerPageAnalysis.ts`, `marks/decide.ts`, `marks/toDecide.ts`, `markNames.ts`, `pageView/marginSigns.ts`, `pageView/pageViewInput.ts`, `manuscriptPages.ts`, `reviewChoiceKeys.ts`, `editMarkerDrop.ts`, `markerText.ts`, `review/panel/ChangePanel.tsx`, `review/ReviewTab.tsx`, `golden.test.ts` and goldens (step C2.1 only) | `markerAssembly.ts`, `markerHunks.ts`, `marks/drafts.ts` |

Expected size: C1 about −100 lines, C2 about −300 lines; `assemble.ts` about 300 lines, no kind
module over 200. A new mark then touches `pass1`, `pass2`, `changes.ts`, its kind module and the
catalogue line.

## 7. Test plan

- **Jest:** the goldens (C2: unchanged from step 1 on), `pageViewModel`/`pageViewInput` tests
  unchanged, a test per kind module (its ranges for a plain change, a pen change waiting and ready,
  a left-out case), the catalogue test (every `ChangeKind` has label, sign and resolve), the
  existing `markerAssembly` tests moved to `assemble.test.ts`; C1: the fake-host tests of §5.
- **Device (short smoke test per part):** C1: change a heading level that makes its page longer;
  Clean up layout for the note and for one linked file. C2: a page with delete, replace with pen
  text, insert, paragraph break, swap, close-up, join, punctuation; Adjust one, Apply page, check
  the text; a page with an unclear mark in To decide.

## 8. Quality (`QUALITY-STANDARDS.md` §9)

- **Agreed before building:** this is the proposal; nothing is built before the go.
- **Reuse:** C1 keeps the layouts (`outlineLayout`, `cleanupLayout`, `layoutAside`), the title
  takeover and the backup payload; C2 keeps `markerDiff`, `swapText`, `paragraphJoin`, `punctText`,
  `edgeShift`, `penEditCaret` and the page view unchanged. New are only the two C1 helpers, the
  `Change` type and the catalogue, each replacing copies.
- **UI:** none changes; `ChangePanel` only takes its title from `changeLabel`.
- **Layers and size:** C1 in `actions/`, C2 in `domain/` (pure, tested); `markerAssembly` (821)
  leaves the limit's reach. Dead code removed: the hunk list, Clean up's unreachable branches.
  Outline moves, Set aside and Delete without a screen are #86 (D1).
- **State:** no new state. Kept choices keep their key (§4.5).
- **Side effects:** C1 changes when pages are numbered for a set-aside removal (only for the Outline
  plan; Clean up's case is removed). C2 changes the golden record's shape once (step 1). No stored
  format, no host call added.
- **Tests:** §7.
- **Product principles:** preview, backup and save before any change stay in one place each
  (`rewritePages`, `markerApply`).
- **Host calls:** unchanged in number; C1 keeps one read per touched page in the check and one in
  the apply, each recycled.

## 9. Decisions (Tilman, 2026-12-10)

- **D1** Outline moves, Set aside and Delete without a screen: out of scope for package 3; a
  backlog issue (#86), not in the 0.5.0 milestone.
- **D2** Clean up's unreachable Set-aside and Delete branches are removed (C1 step 3).
- **D3** Order: page workspace merged into `main` with #84's fixes (PR 85) → C1 → C2. Both in
  0.5.0, before its release.
- **Q2** from packages 1 and 2 stays a measurement: a perf log of a Clean up before and after C1
  as well.

## 10. As built – C1

On the 0.5.0 branch `feature/page-workspace`, three commits. `outlineApply.ts` 444 → 282 lines,
`cleanupApply.ts` 449 → 290; new `pageRewrite.ts` (174) and `rewriteCheck.ts` (75); four new tests
with a fake host (`__tests__/actions/pageRewrite.test.ts`, `rewriteCheck.test.ts`).

As designed, with these differences:

- `PageRewrite.edits` gets `{now, at}` and returns `modify` and `remove` by the page as read and
  `inserts` by the page after the rewrite, so a plan never shifts page numbers itself.
  `titles` gets the page count afterwards, the pages that got new textboxes and `at`.
- The edits are built right after the textboxes are found, before the backup; nothing is written
  before the backup, as before.
- New textboxes are written in page order for both (the Outline plan wrote them in the order it
  collected them; on one page the order is unchanged).
- `applyCleanup` no longer takes the plan: with the Set-aside and Delete branches gone (D2) it
  needs only the check.
- `findBlocksAgain` and `changedSinceRead` are exported from `pageRewrite.ts`: the one place for
  "a textbox changed since it was read".

## 11. As built – C2

On the 0.5.0 branch `feature/page-workspace`, three commits (golden record, hunks out, Change and
the catalogue). `src` is about 270 lines shorter. `markerAssembly.ts` (821 lines),
`markerHunks.ts` and `marks/drafts.ts` are gone; new are `marks/changes.ts` (128),
`marks/assemble.ts` (264) and `marks/kinds/` (nine files, the largest 125). Tests: the assembly
tests moved to `__tests__/marks/assemble.test.ts` and `assembleFineMarks.test.ts`; new
`__tests__/marks/kinds.test.ts` (the catalogue and each kind).

As designed, with these differences:

- Steps 3 to 5 are one commit: `Change` and `ReviewChange` came in together with the catalogue,
  so the old assembly was not rewritten twice.
- The golden record holds the contract from step 1 on; changes are recorded by place, so it
  doesn't depend on the order the assembly builds them in. One intended change: an insertion
  between paragraphs has its own kind, `newParagraph` (before: `insert` with a textbox `new:…`);
  `changeLabel`, the margin sign and the Outline's count go by the kind now.
- `kinds/common.ts` holds what the kinds share (pen status and text, placeholder, edges, the
  `resolve` types, `RowOptions`). Swaps, joins and new paragraphs have no `resolve` in `KINDS`;
  `swap.ts`, `join.ts` and `insert.ts` `newParagraphOf` are called by the assembly after the
  others, as before.
- `ReviewChange` keeps `textStart` (where the change starts after the nudges): the review jumps
  there and To decide's place uses it.
- The reading order of new paragraphs (`newParagraphOrder`) stays in `assemble.ts`: the list of
  changes and ‹ › need it.
- The row wordings that only the hunk list and the old rows used are removed:
  `formatOperationSnippet`, `shortenSnippet`, `swapSummary`, `closeUpSnippet`, `spaceSnippet`,
  `punctuationSnippet`, `bracketSnippet`, `lastWords`. A change To decide lists because it can't
  be made now is named with `changeLabel` and shows the words of its range (CHANGELOG).
- `dropItemOfOperation` is `dropItemOfChange`; `DecideOption.draft` is `change`;
  `ManuscriptEntry` holds `change` instead of `hunk` and `operation`.
