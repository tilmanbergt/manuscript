# Technical design: Page shifts keep pen edits (quick fix), a fuller report, layer experiments

Status: **built** (S1–S3 on `fix/page-shift-sync`); device test open. Goes into the repo as
`docs/dev/history/technical-design-page-shift-fix.md`. The fuller design (page ids in layer names,
page map, copies) follows after the experiments: `technical-design-page-ids.md`.

## 0. Exact failure and facts

### 0.1 Report 1 — "Coach Haltung Edit.note", 0.3.0-alpha+05c946c, A5 X (2026-11-30 06:19)

Four replacements were tagged and linked on p.4 (numbers 1–4 on the page). A blank page was
inserted before it; the page became p.5. The Review showed the four marks as "Strike with a
loop · Replace mark without new text" under To decide, and no linked text.

**Root cause** (`actions/penEditReview.ts`, `syncPenEditsWithPage`): every page read first syncs
the pen-edit index with the page:

- *stale*: an active entry of this note whose `page` is this page and whose badge (`snippet`
  element) is not on it → `state: 'dropped'`, `doneAt` set;
- *moved*: an **active** entry whose badge is on this page but whose `page` is another → gets
  this page.

After the insert the entries still said p.4. The card opened on (or first read) the new blank
p.4: all four were *stale* and dropped. Reading p.5 then found their badges, but *moved* only
takes active entries, and the page's pen-edit context only takes active entries, so the marks
fell back to plain replace marks without text. Opening on p.5 first would have moved them
correctly: the result depends on the order pages are read.

Housekeeping removes dropped entries 3 days after `doneAt` (around 2026-12-03).

### 0.2 Report 2 — "Testnote.note", copy test (2026-11-30 10:29)

Tilman tagged and linked one replacement (`pe-20261130-112700-968`, number 1) on p.3, then
lasso-copied text, badge and mark onto p.3, and the text with its badge onto p.4.

- **`userData` survives lasso copy/paste**, on the same page and onto another page, for every
  role that was copied: `stroke`, `mark`, `snippet`, `snippetnum`, `marknum` (p.3: every role
  twice, the strokes with new `numInPage`; p.4: `stroke`, `snippet`, `snippetnum`). The copied
  mark has identical stroke statistics, shifted.
- p.3 was read first: one pen edit, **paired**, no hint of the duplicate (`resolvePenEdit` takes the
  last badge, all strokes of the id, the strike by its stored rect).
- p.4 was read next: the entry **moved to p.4** ("Its mark is no longer on the page", placeOpen).
  Reading p.3 again would move it back: copies make an entry jump between pages.
- The text export of p.3 is `["or shorter", "1", "1", "1", "1"]`: the badge numbers leak into the
  export (backlog, not in this change).
- `note.currentPage` in the report is 1-based; `markers.pages` and the marker log's `page` are
  0-based.

### 0.3 Facts from Tilman (device, 2026-11-30) and the SDK docs

- Copying or moving a page (page overview) copies or moves all its layers.
- Layer names up to 40 characters work, `-` included.
- Empty custom layers survive (save, reopen).
- SDK docs: layers are per page; ids `-1` background, `0` main, `1`–`3` custom (deletable,
  renamable, hideable); textboxes, titles and links only on the main layer; insertImage and
  insertFiveStar act on the current layer; no page id, no page copy/move API; the only plugin event
  is `event_pen_up`.

These go into `supernote-host-facts.md` with this change.

## 1. Scope

**In:**
- **Q1** The page sync never drops on a single page read; entries become `lost` and come back
  when their badge is found. This morning's four entries come back on the next read of p.5.
- **Q2** The report carries what diagnosing this needs: the note's pen-edit entries, every page's
  tagged elements and layers, the sync's decisions.
- **Q3** A temporary **Layer experiments** button that measures and checks the layer API on the
  device, for the page-id design.

**Out (next design, after Q3's results):** page ids in layer names, the page map, copies
(automatic copies, duplicates on a page), the composite key, tag-time sync, ignored marks by
paragraph. **Backlog:** badge numbers in the export.

## 2. Q1 — sync without dropping

### 2.1 Model (`domain/penEditModel.ts`)

- `PenEditState = 'active' | 'applied' | 'dropped' | 'lost'`. `lost`: "we don't know where it
  is". It shows nowhere (not in Review lists, not in To decide, not in tag numbers) because every
  reader already takes only `active` entries.
- New fields, parsed with defaults so old indexes read unchanged:
  - `lostAt: string | null`
  - `dropReason: 'user' | null` — set when the user drops (Review Drop, Drop all ignored,
    comment/image Drop). Entries dropped by older builds have `null`.

### 2.2 The sync rule (`domain/penEditSync.ts`, pure, new)

`planPageSync(index, notePath, page, idsOnPage, now) → {lost, found}`:

| Entry | Badge on this page | Result |
|---|---|---|
| active, this note, `page` = this page | no | `lost`, `lostAt = now` |
| active, other page or other note path | yes | `page`/`notePath` = here (as today) |
| `lost` | yes | active, here, `lostAt = null` |
| `dropped` with `dropReason: null` (dropped by an older build's sync) | yes | active, here, `doneAt = null` |
| `dropped` with `dropReason: 'user'` | yes | unchanged (a decision) |
| `applied` | yes | unchanged (its text is already in the paragraph; reviving would apply it twice) |

`applyPageSync(index, plan)` returns the new index. `actions/penEditReview.ts` runs the plan
**inside** `changePenEditIndex(current => …)` (today the plan is computed from an earlier read,
outside the store's serial queue).

**Why reviving legacy drops is safe enough:** a user Drop removes the badge and numbers from the
page, so a badge still on a page with a `dropped` entry means the sync dropped it. The one
exception is a Drop whose badge removal failed (the Drop reports that as an error); such an entry
would show again in the Review and can be dropped again. Each revival is logged.

**Known limits (fixed by the page-id design):**
- Copies on two pages still make an entry jump between them (no loss, only the place changes).
- Tagging on a shifted page before the Review read that page counts numbers from the old page's
  entries (the tag reads single elements, not the page).

### 2.3 Drops by the user

`setPenEditsState(ids, 'dropped')` (Review Drop, Drop all ignored) and `dropNote` set
`dropReason: 'user'` with `doneAt`. Apply sets `applied` as today.

### 2.4 Housekeeping (`domain/housekeeping.ts`)

`lost` entries are removed **30 days** after `lostAt` (`HOUSEKEEPING_LIMITS.lostPenEditDays`),
their folders with them; applied and dropped as today (3 days). A `lost` entry keeps its strokes
and picture, so it can come back with its recognized text.

### 2.5 Tests (Jest, `__tests__/domain/penEditSync.test.ts`)

- **This morning's order:** four entries on p.4; page inserted; read p.4 (blank) → lost; read p.5
  → active on p.5. (The same sequence through today's rule drops them: the test names it.)
- Read p.5 first, then the blank p.4 → moved, nothing lost.
- Page deleted before; pages reordered (two entries swap pages).
- Badge erased → lost; badge back (undo) → active.
- User-dropped and applied entries are never revived; legacy dropped (no reason) is.
- Other note path; entries of other notes untouched.
- Parse: old entries without `lostAt`/`dropReason`; state `lost` round trip.
- Housekeeping: lost kept 29 days, removed after 30; lost without `lostAt` counts from `createdAt`.

## 3. Q2 — a fuller report

`domain/problemReport.ts` and `actions/problemReport.ts`. Every new page number is **1-based**
(as in the UI and `note.currentPage`); the existing marker log keeps its 0-based `page`, and the
report says so in `pageNumbering: {note: 1, pages: 1, penEdits: 1, markers: 0}`.

- **`penEdits`**: every entry of the open note, all states (cap 200, newest first): `id`, `kind`,
  `state`, `page`, `number`, `mark` (`replace` / `caret` / none), `awaitingMark`, `createdAt`,
  `doneAt`, `lostAt`, `dropReason`, `recognized` (length only; the text only with "Include the
  text of this page").
- **`pages`**: read when the report is written, for every page of the open note (cap 60), each:
  `page`, `elementCount`, `types` (count per type and layer), `layers` (`getLayers`: id, name,
  visible, current), `tagged` (id, role, `layerNum`, `numInPage`, rect for every element type),
  `ms` for `getLayers` and `getElements`, or `error`. A page that fails is recorded and the report
  goes on. Status while writing: "Reading page 3 of 11…".
- **`syncLog`**: the newest 100 sync decisions of this JS context (`utils/penEditSyncLog.ts`,
  kept across card openings like the error log): `at`, `page`, `lost`, `moved` (id, from page),
  `revived` (id, from state).
- Timing stages: `report.pages`.

Tests: `problemReport` builds the sections, redacts recognized text without the tick, page
numbers 1-based, caps.

## 4. Q3 — temporary Layer experiments button

**Temporary:** it exists for the page-id design and is removed before the next release (the
release check in `RELEASING.md` gets a line until then). This is the stated exception to "every
user-visible change gets a CHANGELOG line": it gets none.

**Where:** Settings → Diagnostics, under Report a problem: **Layer experiments**, with the line
"Writes test layers and a scratch page to this note. Use a test note." A first tap arms it
("Tap again to run"), the second runs it. **Remove test layers** next to it deletes every layer
whose name starts with `ManuscriptID-test` on every page (for after X8 with "keep").

**What it writes:** a scratch page appended at the end of the note (removed at the end), and on
the current page only a hidden test layer (deleted at the end unless "keep" is set). It never
touches textboxes, strokes or the user's layers. Results: `manuscript-layer-experiments-<time>.json`
in EXPORT and a one-line summary in the status line ("12 checks, 11 passed; file in EXPORT.").

| # | Experiment | Records |
|---|---|---|
| X1 | `getLayers` on every page | ms per page (min, median, max), the layers as returned |
| X2 | scratch page: `insertNotePage` at the end, then `getLayers` | the default layers of a new page |
| X3 | scratch page: `insertLayer` (free id 1–3, name `ManuscriptID-test-<6 chars>`, hidden, not current) | success, ms, `getLayers` after: name, visible, current flags unchanged |
| X4 | scratch page: `modifyLayers` rename to a 40-character name, show, hide | success, ms, read back |
| X5 | scratch page: a tiny geometry with `userData` on the hidden test layer, then `getElements` | inserted?, returned while hidden?, its `layerNum` and `userData` |
| X6 | scratch page: `insertLayer` until refused | how many custom layers, the error message |
| X7 | scratch page: `deleteLayers`, `getLayers` | success, ms |
| X8 | **current page:** `getElements` → `insertLayer` (hidden, not current) → `getElements` → `getLayers` → `deleteLayers` (unless keep) | user's current layer unchanged?, element count and every `numInPage` unchanged?, ms per step |
| X9 | scratch page removed (`removeNotePage`), page count back | success, ms |

Every call goes through `sdkResult` checks; a failed step is recorded and the run goes on where it
can (X3 failing skips X4–X7). Timings as perf stages `layer.get`, `layer.insert`, `layer.modify`,
`layer.delete`, `layer.experiments`.

**Afterwards, by hand** (things the API can't see; the button's result line lists them):
1. Run once with "keep": open the layer panel on the current page. Is `ManuscriptID-test-…` there,
   hidden, readable? Does your pen still write on your layer?
2. Did the page redraw or flash during X8? Did the scratch page show up in the page overview?
3. Undo right after the run: does it undo a layer change?
4. Lasso-copy tagged text into another note: is `userData` kept? (Report afterwards.)

## 5. Files

| File | Change |
|---|---|
| `domain/penEditModel.ts` | `lost`, `lostAt`, `dropReason`; parse/serialize |
| `domain/penEditSync.ts` (new) | `planPageSync`, `applyPageSync` |
| `actions/penEditReview.ts` | sync through the plan inside `changePenEditIndex`; `dropReason` on Drop; log to the sync log |
| `actions/noteEdit.ts` | `dropReason: 'user'` |
| `domain/housekeeping.ts` | lost entries: 30 days |
| `utils/penEditSyncLog.ts` (new) | bounded sync log |
| `supernote/noteLayers.ts` (new, stays) | `getLayers`, `insertLayer`, `modifyLayers`, `deleteLayers` wrappers; `pageLayerSummary` for the report |
| `domain/problemReport.ts`, `actions/problemReport.ts` | `penEdits`, `pages`, `syncLog`, `pageNumbering` |
| `domain/layerNames.ts` (new, stays) | `freeCustomLayerId`, `testLayerName`, `isManuscriptLayer` |
| `actions/layerExperiments.ts` (new, temporary) | X1–X9 |
| `screens/manuscript/settings/DiagnosticsSettings.tsx` | the two temporary buttons |
| `docs/dev/supernote-host-facts.md` | §0.2–0.3 facts |
| `CHANGELOG.md` | Fixed: tagged texts no longer lost after inserting or deleting pages; they come back on the next Review. Changed: Report a problem includes the tagged texts and layers of every page. |
| `RELEASING.md` | "Remove Layer experiments" until the page-id design ships |

## 6. Steps

| Step | Content | Check |
|---|---|---|
| S0 | `main` = `main` + `feature/import-from-url` + `claude/amazing-cerf-o10e91` (CHANGELOG conflict: keep both "Fixed" lines) | `npm run check`, CI green |
| S1 | Q1 + tests | `npm run check` |
| S2 | Q2 | `npm run check` |
| S3 | Q3 | `npm run check` |
| Device | see §7 | before Thursday |

One branch `fix/page-shift-sync` from the merged `main`, one commit per step.

## 7. Device test

1. **Coach Haltung Edit.note** (before 2026-12-03): open the card on p.5 → the four replacements
   are back with their numbers and recognized text; the report's `syncLog` shows four revivals.
2. Test note: tag two texts on p.2, insert a page before it, open the card **on the blank page**,
   then p.3: nothing lost; report shows lost → revived.
3. Delete the page before; move the page in the page overview: same.
4. Erase a badge: the entry is gone from the Review; undo: back.
5. Drop a text in the Review, then undo the erase of its badge on the page: stays dropped.
6. Report a problem on an 11-page note: `pages` complete, time to write.
7. Layer experiments on a test note, once without and once with "keep", then the four manual
   checks of §4.

## 8. Open points

- Should `lost` entries be visible anywhere (a count in Settings → Diagnostics)? Proposed: only in
  the report.
- X5 needs a geometry on a non-main layer; if `insertElements` refuses it, the page-id design does
  not need it (the id is the layer name), only the question "does the Review read other layers"
  stays open.

## As built

- **S1** as designed, with these details:
  - `lostAt` and `dropReason` are written only when set, so older entries read back unchanged.
    Found entries lose both (and `doneAt`).
  - `changePenEditIndex` writes nothing when the change returns the index it was given: the page
    sync now asks on every page read, and a write per read would cost time
    (`page.penContext`).
  - `setPenEditsState` takes only `applied` or `dropped`; `dropped` sets `dropReason: 'user'`
    (Review Drop and Drop all ignored); `dropNote` (comments, images) too.
- **S2** as designed. The sections live in `domain/reportSections.ts`; the report's own module
  (`domain/problemReport.ts`) adds `pageNumbering`, `penEdits`, `pages`, `syncLog`. Reading the
  pages shows "Reading page n of m…" under Report a problem. The crash card's report (ScreenFrame)
  reads the pages too.
- **S3** as designed. `supernote/noteLayers.ts` (the layer wrappers, kept for the page-id design)
  also holds `insertProbeGeometry` for X5 (temporary). The SDK's own checks refuse `layerId`
  outside 0–3 in `insertLayer`/`modifyLayers`, so `modifyPageLayers` leaves the background out.
  X4 passes only the test layer to `modifyLayers` (the SDK docs: layers not passed are ignored).
  Stated exception to "preview and backup before a change": the experiments never touch the
  user's textboxes, strokes or layers; they add and remove only their own layers and a scratch
  page, on a note the user picked for testing (two taps).
