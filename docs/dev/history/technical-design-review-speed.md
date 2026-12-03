# Technical design: Review speed — quiet pages, the cache across page shifts, recognized texts kept

Status: **built** (2026-12-01; device test open); implemented together with
`technical-design-copies-and-insert-here.md` (§13). Goes into the repo as
`docs/dev/history/technical-design-review-speed.md`. Builds on `technical-design-manuscript-cache.md`
(the cache, the fingerprint, the check queue) and `technical-design-page-shift-fix.md` (the `lost`
state and the page sync), and replaces the ideas in `claude/ideas-review-speed.md`. The page-id
design is not pursued: the fingerprint pool (R3) takes its place.

## 0. Requirements (agreed with Tilman, 2026-12-01)

1. **Pages without anything to review are known quickly** and never shown as "?". Rule (Tilman):
   marks only matter on a page that has tagged texts or textboxes.
2. **No full analysis in the background.** The background checks pages against the cache and the
   quiet rule; a page that needs the analysis stays "?" until it's tapped or read with "Read n
   pages". A page cached before that changed is read again in the background, as today.
3. **Inserting, deleting or moving pages keeps what was read.** Pages are found again by their
   fingerprint, wherever they are now.
4. **Pages the plugin creates** (import, new pages from Outline apply, Clean up, the aside area)
   show ✓ at once, faint until checked.
5. **A recognized text is never forgotten** by the plugin on its own: not by Recognize again
   failing, not by housekeeping, not by tagging the same handwriting again.
6. Small savings that are easy on the way.
7. **Show from the cache, act on fresh reads** (unchanged): Apply, Drop and Outline apply read their
   pages fresh. A page must never show ✓ (not faint) without having been checked.

Ignored marks are matched within the whole note, not by page number: that is F3 of the copies design
(§7, step C2).

## 1. Current state (code facts)

- `readMarkerPage(notePath, page, {reuse})` (`actions/markerPageAnalysis.ts`): `getElements` →
  with `reuse`, fingerprint and cache compare **by page number** → else `analyzePage`.
- `analyzePage` loads the pen-edit context (index read, page sync) and writes the diagnostics
  context (`getPageSize`) **before** it checks `markers.length === 0 && pen.entries.length === 0`
  and returns `createEmptyPreview()`.
- The cache (`actions/manuscriptCache.ts`) is `notePath → page → {fingerprint, preview}`;
  `openCachedNote` wipes a note whose page count changed. A hit skips the page sync.
- The fingerprint (`domain/pageFingerprint.ts`) has no page number in it: elements (type,
  `numInPage`, layer, `userData`, rects, textbox text and style), the active pen entries tagged on
  the page (id, kind, number, state, mark, …), calibration.
- Marks act only on textboxes: pass 2 places on `TextboxView`s of `isNormalTextElement` textboxes
  (non-empty text, main layer, not our numbers); unclear marks reach To decide only when on or
  beside a textbox (`unclearItems` → `onOrBeside`). With no textbox, pass 1/pass 2 give no change
  and no To decide item.
- The pen-edit index is already kept in memory (`penEditStore.ts`, `cachedIndex` checked by file
  mtime and size): no saving left there.
- `getPageSize` runs on every full read (`logContext`, diagnostics) and again for `pageWidthOf`.
- The plugin shifts pages itself: import (`insertTextboxPages` creates pages at positions), Outline
  apply and Clean up (`insertNotePages`), the aside area (new page at the end).
- After an Outline apply the Review rechecks its pages by their old numbers and keeps its old page
  count (`useManuscriptReview.recheck`).
- Recognized text lives in the index entry (`recognition`, `correctedText`). It can be lost:
  - **Recognize again** sets `recognition` to waiting with empty text and clears the correction
    (`resetRecognition`, `setPenEditCorrection(id, null)` in the hook) before recognizing.
  - **Housekeeping** removes `lost` entries 30 days after `lostAt`, applied and dropped ones after
    3 days, with their folder (strokes, picture).
  - **Tagging the same handwriting again** (after a Drop that kept it: its strokes keep their
    `stroke` tag) makes a new entry with `WAITING_RECOGNITION` and no correction.
- Ignored marks are stored per note **and page number** (`ignored-marks.json`, `IgnoreKey = {rect,
  hash}`; `isIgnored` compares hash and rect with a slack).

## 2. R1 — Quiet pages

### 2.1 The rule (`domain/quietPage.ts`, pure, new)

```ts
isQuietPage(elements: PageElementData[], activeEntriesOnPage: number): boolean
```

A page is **quiet** when all of these hold:
1. `activeEntriesOnPage === 0`: no active index entry of this note has this page;
2. no element carries pen-edit `userData` of any role (`parsePenEditUserData`);
3. no `isNormalTextElement` textbox, **or** no `isSupportedEditMarkerElement` stroke/line.

Why it gives the same result as the full analysis:
- (1) and (2) mean the page sync has nothing to do (no stale entry to mark lost; moving and
  reviving need a badge on the page) and there are no pen edits, comments or images.
- (3) Without textboxes no mark places and no unclear mark is listed; without strokes there are no
  marks. So the analysis would list nothing, and no textbox is measured (no font warning).

### 2.2 Where it runs

`readMarkerPage`, after `getElements` and before the pen context:
- on a fingerprint miss (or with `reuse: false`), when the page is quiet: `createEmptyPreview()`,
  remembered with its fingerprint; `perfEvent('page.quiet')`, `logEditMarker('quietPage', {page,
  elements, textboxes, strokes})` so the report still shows it.
- `activeEntriesOnPage` comes from the index in memory (one `stat` of the index file).

### 2.3 Small savings

- `getPageSize` once per note while the card is open: a `pageSizeOf(notePath)` memo in
  `markerPageAnalysis.ts`, cleared with `clearMarkerDiagnostics()`. Used by `logContext` and
  `pageWidthOf`. (All pages of a note have one size; the memo falls back to the call when the first
  answer was an error string.)
- `logContext` runs only on full reads (it does already; quiet pages skip it with 2.2).

### 2.4 Tests (`__tests__/domain/quietPage.test.ts`)

- Each condition alone makes a page not quiet; textboxes only, strokes only, empty page: quiet.
- An empty textbox and a page of strokes: quiet. Our badge alone: not quiet.
- **Equivalence**: for the stroke fixtures in `__tests__/marks/` that make marks on textboxes,
  `resolvePage(strokes, [])` gives no marks, and `unclearItems(refused, strokes, [])` gives no item.
  Pins that "no textbox → nothing to review" stays true when pass 1/2 change.

## 3. R2 — Background probe of unread pages

### 3.1 Reading modes

`readMarkerPage(notePath, page, {reuse, full})` with `full: boolean` (default `true`):

| Result after `getElements` | `full: true` (today's reads and checks) | `full: false` (probe) |
|---|---|---|
| pool hit (R3) | cached preview | cached preview |
| quiet | empty preview | empty preview |
| otherwise | full analysis | `{preview: null}`: not read |

`MarkerPageRead` becomes `{preview: EditMarkerPreview; reused: boolean} | {preview: null}`.

### 3.2 Queue (`usePageChecks.ts`)

The queue holds `{page, mode: 'check' | 'probe'}`:
- **check**: a page shown from the cache (as today, `full: true`: a changed page is read again).
- **probe**: a page not known (`full: false`).

On opening (`useManuscriptReview`): the current page first (foreground, as today), then every other
page nearest first (`checkOrder`), cached pages as check, the rest as probe. Pause before foreground
reads and stop before writes are unchanged.

A probe that finds the page (hit or quiet) sets it to `read`; one that doesn't leaves it `unread`:
its chip stays "?" and "Read n pages" counts it. While queued, every chip is faint (as today).

Cost: one `getElements` and one fingerprint per page (40–95 ms, measured), no analysis, no
recognition.

## 4. R3 — The cache across page shifts

### 4.1 Cache (`actions/manuscriptCache.ts`)

```ts
type CachedNote = {
  pageCount: number;
  /** Page number → fingerprint, valid for this page count. */
  pages: Map<number, string>;
  /** Fingerprint → what was read; survives page-count changes. */
  pool: Map<string, {preview: EditMarkerPreview; readAt: number}>;
  outline: ScannedTextBox[] | null;
  /** Pages the plugin created, shown ✓ faint (R4). */
  written: Set<number>;
};
```

- `openCachedNote(notePath, pageCount)`: same count → pages as today; **different count** → `pages`,
  `outline` and `written` are cleared, the **pool is kept**; returns `{pages, shifted: true}`.
- `poolHit(notePath, fingerprint)`: the pool entry, or null.
- `rememberPage(notePath, page, fingerprint, preview)`: sets `pages[page]` and `pool[fingerprint]`.
- `forgetPages(notePath, pages)`: removes those pages **and their pool entries** (an apply, a drop,
  an ignore: their fingerprint must not bring back the old preview).
- The pool is capped at `2 × pageCount + 20` entries per note; the oldest `readAt` go first.

### 4.2 A hit at another page (`readMarkerPage`)

With `reuse`, after `getElements`: fingerprint → `poolHit`. A hit whose `preview.base.page` is not
this page is **relocated**:
1. `base.page = page`, and the preview assembled again from that base
   (`assembleMarkerPreview(base, base.penStates)`, its `fontWarning` kept): `applyPlan.page` comes
   from `base.page`, and `markerApply` reads `plan.page` fresh. An empty preview (no base) needs
   nothing.
2. **The page sync runs**, on every hit, whether relocated or not: `syncPenEditsWithPage(notePath,
   page, idsOnPage)` when the page has snippet tags or the index has active entries for it. It writes
   only when an entry moves (`changePenEditIndex` writes nothing otherwise). The index entries' `page`
   follows their badges, so a later read of the old page doesn't mark them lost.
3. Pen states fresh from the index (`withPenStates`, as today).
4. `rememberPage` under the new page number; `perfEvent('page.relocated', {page, from})`.

Ignored marks match within the note (S4), so a relocated preview's To decide is still right.

Pages with equal fingerprints (blank pages, copied pages) share one pool entry. A copied page with
tagged texts makes its entries move to the page read last, the same as a full read
(`technical-design-page-shift-fix.md` §2.2, known limit).

### 4.3 The page count while the card is open

`recheck` (after an Outline apply or Clean up, which may insert pages) reads the note info again.
If the page count changed: `openCachedNote` with the new count, the Review's pages reset to unread
except what the pool finds, and the queue probes them (current page first). Today it rechecks by the
old numbers and keeps the old count, so new pages at the end don't show until the card opens again.

### 4.4 Tests (`__tests__/domain/manuscriptCache.test.ts`, extended)

- Count change keeps the pool, clears pages; a fingerprint found again under another page number.
- `forgetPages` removes the pool entries; the cap removes the oldest.
- Relocation (pure part, `domain/manuscriptPages.ts` `relocatePreview`): `base.page`, `applyPlan.page`
  and the hunks' page follow; an empty preview stays empty.

## 5. R4 — Pages the plugin created

- `rememberWrittenPages(notePath, pageCount, pages)` in the cache: called after
  - an import (`insertTextboxPages`: the pages it created, not the current page it wrote on),
  - Outline apply and Clean up (`insertNotePages`: the pages inserted),
  - the aside area's new page.
  These pages hold only textboxes the plugin wrote: quiet by §2.1 (3).
- On opening, with the same page count: written pages that aren't cached show as `read` with an
  empty preview **and are queued first as probe**, so their chips are ✓ faint until probed. With
  another page count the hint is dropped (the probe finds them anyway).
- A probe that finds a written page not quiet (the user wrote on it) shows it as unread "?".

Test: written pages shown, queued first, dropped on another page count.

## 6. R5 — Recognized texts are kept

### 6.1 Recognize again

- `resetRecognition(id)` keeps the text: `recognition = {...old, status: 'waiting'}`; the correction
  stays. The hook no longer calls `setPenEditCorrection(id, null)` and shows the old text while it
  waits.
- `recognizePenEdit`:
  - new text (`done`) → stored, and **the correction is cleared** (the user asked for a new reading);
  - failed or empty, with an old text → the old recognition goes back (`status: 'done'`, old text),
    the correction stays, and the state carries `retry: 'kept'`. The Review says "Could not read it
    again: the earlier text stays."
  - no old text → as today.
- `textOf(entry)` is unchanged (`done` text or the correction). A waiting entry isn't ready to apply,
  as today.

### 6.2 Housekeeping (`domain/housekeeping.ts`)

- **Lost entries are not removed** while their note exists. Only when the note file no longer
  exists are they removed, 30 days after `lostAt` (the note list comes from the existing
  orphan-records check).
- **Dropped by the user**: kept **30 days** (was 3), so tagging the same handwriting again (6.3) can
  reuse their text. Applied: 3 days, as today (their text is in the paragraph).
- `HOUSEKEEPING_LIMITS`: `penEditDays: 3` (applied, folders without entry, broken indexes),
  `droppedPenEditDays: 30`, `lostPenEditDays: 30` (for deleted notes only).

### 6.3 Tagging the same handwriting again (`actions/penEditTag.ts`, `domain/penEditModel.ts`)

At tag time the lasso's strokes and the index are read already. If **every** handwriting stroke
carries a `stroke` tag of **one** earlier entry, that entry is `dropped` or `lost`, has a text
(`done` or a correction), and its stroke count equals the lasso's: the new entry takes over its
`recognition` and `correctedText` (pure `inheritedText(old, strokeCount)`). Otherwise as today
(waiting). The old entry stays as it is.

### 6.4 Tests

- `penEdits.test.ts`: reset keeps text and correction; a failed/empty retry restores the old text;
  a new text clears the correction.
- `housekeeping.test.ts`: lost kept while the note exists, removed 30 days after `lostAt` when it
  doesn't; dropped kept 29 days, removed after 30; applied after 3.
- `inheritedText`: same entry and count → inherited; mixed ids, other count, active or applied old
  entry, no text → not.

## 7. Ignored marks per note (= copies design F3, step C2)

- `ignoredInNote(file, notePath)`: the keys of every page of the note. `readIgnoredMarks(notePath,
  page)` returns them (the `page` parameter goes). Writing stays under the page it was ignored on
  (the file format doesn't change).
- An ignored mark is found again on whatever page it is now, also on a copy of the page. Two equal
  unclear marks at the same place on different pages are both ignored by one Ignore: accepted.
- Test (`__tests__/marks/` or `domain/`): ignored on p.4 → still ignored when read as p.5.
- CHANGELOG (Fixed, with the page-shift line): ignored marks stay ignored after pages are inserted,
  deleted or moved.

## 8. Files

| File | Change |
|---|---|
| `domain/quietPage.ts` (new) | `isQuietPage` |
| `domain/manuscriptPages.ts` | `relocatePreview`; queue items with mode |
| `actions/manuscriptCache.ts` | pool, `poolHit`, `rememberWrittenPages`, cap, `forgetPages` with pool |
| `actions/markerPageAnalysis.ts` | quiet path, `full`, pool hit with relocation and sync, `pageSizeOf` memo |
| `actions/penEditReview.ts` | sync callable on a hit; `resetRecognition` and `recognizePenEdit` keep text |
| `screens/manuscript/usePageChecks.ts` | check/probe items |
| `screens/manuscript/useManuscriptReview.ts` | opening with probes and written pages; `recheck` reads the note info; Recognize again |
| `actions/textImport.ts`, `outlineApply.ts`, `cleanupApply.ts`, `asideArea.ts` | `rememberWrittenPages` |
| `domain/housekeeping.ts`, `actions/housekeeping.ts` | limits by state, lost kept while the note exists |
| `domain/penEditModel.ts`, `actions/penEditTag.ts` | `inheritedText` at tag time |
| `domain/marks/toDecide.ts`, `storage/ignoredMarks.ts` | `ignoredInNote` (C2) |
| `utils/perf.ts` | stages `page.quiet`, `page.relocated`, `page.probe`, `card.shifted` |
| `docs/dev/design-overview.md` | the cache section: pool, quiet pages, probes |
| `CHANGELOG.md` | see §10 |

`useManuscriptReview.ts` is at 691 lines; the opening part (cache, written pages, queue) moves to
`useReviewOpening.ts` to stay well under 1,000.

## 9. Steps

One branch `feature/review-speed-copies` from `main` (45e3ec6, page-shift fix merged), carrying this
design and the copies design. One commit per step, `npm run check` after each. Order and reasons in
§13.4.

## 10. CHANGELOG (Unreleased)

- Changed: the Review knows pages without marks or tagged texts at once and checks the other pages
  in the background; "?" stays only on pages that need reading.
- Changed: after inserting, deleting or moving pages, the Review keeps what it has read.
- Fixed: Recognize again no longer loses the earlier text when the new reading fails.
- Changed: tagged texts that were lost or dropped keep their recognized text; tagging the same
  handwriting again reuses it.

## 11. Device test

1. Import a 20-page text, open the card: current page at once, chips ✓ faint → ✓ within a few
   seconds; timings: `page.quiet` per page, no `page.penContext`.
2. Write a strike on p.7 before opening: p.7 stays "?"; tap → read, change shown.
3. A page of handwritten notes without textboxes: ✓.
4. Read every page (some with marks and tagged texts), close the card, insert a blank page before
   p.3, open: the pages after it are found again (`page.relocated`), tagged texts keep their
   numbers and text, the blank page ✓. Same with deleting a page and moving one in the page overview.
5. Outline apply that inserts a page: the Review shows the new page count and the moved pages.
6. Recognize again with the card closed during recognition, and on a stroke that reads as empty:
   the earlier text and correction stay.
7. Drop a text keeping the handwriting, tag it again: the text comes back with its correction.
8. Ignore an unclear mark on p.4, insert a page before: on p.5 it stays ignored (S4).

## 12. Open points

- **Q1** The fingerprint holds `numInPage`. If NOTE renumbers the elements of pages it moves (on a
  save), moved pages are misses instead of hits: no harm, only slower. The device test (11.4) and
  `page.relocated` show it.
- **Q2** Lost texts are kept as long as their note exists. If the plugin folder grows from it, a
  "Remove lost texts" in Settings → Diagnostics can follow (backlog).
- **Q3** Layer experiments: the button was temporary for the page-id design, which is dropped.
  Proposal: remove it (and the `RELEASING.md` line) in this package's Docs step, keeping
  `noteLayers.ts`'s `getLayers` wrapper that Report a problem uses.

## 13. Together with the copies design

`technical-design-copies-and-insert-here.md` (agreed 2026-12-01) changes the same code: the page
sync, the pen-edit model, housekeeping, ignored marks. Checked against each other:

### 13.1 Same thing in both

- **F3 = §7**: ignored marks per note. Built once, in C2.
- **No page ids** in either: the badges (copies) and the fingerprint pool (R3) replace them.

### 13.2 Adjustments to this design

1. **Fingerprint and copies.** The fingerprint takes the pen entries whose id is in the page's
   snippet tags (`fingerprintOf`). A copy's id is `<id>-c<n>`, its tag is the original's. The
   fingerprint takes the active entries whose **`tagId`** is on the page, all occurrences, **without
   filtering by their recorded page**: filtering by page would make every shifted page a miss before
   its sync ran.
2. **The sync on a hit (§4.2) is the copies design's sync**, case 3 included: an entry recorded on
   another page makes it read that page once (moved or copied?). After a page insert, every
   relocated page with tagged texts pays one `getElements` of its old page number, in the
   background; reads of the same page are shared within one sync round. A probe that hits does this
   too, but never a full analysis.
3. **Quiet rule (§2.1)**: copies carry tags, so a page with a copy is never quiet;
   `activeEntriesOnPage` counts copies.
4. **Pen states of a copy** come from the original's recognition (`copyOf`) and the copy's own
   correction and edges: `stateOf` gets the original's entry. `currentPenStates` likewise.

### 13.3 Adjustments to the copies design

1. **Housekeeping (its 1.6) keeps the original's entry, not only its folder,** while any copy is
   kept: a copy reads its recognized text from the original's entry. With R5: an applied original
   stays while a copy is active, lost or dropped within its limit.
2. **Recognize again on a copy** works on the original's recognition (shared text, R5 6.1 rules);
   clearing the correction on a new text touches only the occurrence where it was tapped.
3. **Tagging the same handwriting again (R5 6.3)** finds the occurrence by the strokes' tag id: the
   recognition is the original's; the correction is taken from the dropped or lost occurrence on this
   page whose badge is nearest to the lasso, if there is one.

### 13.4 Steps

| Step | Content | Why here |
|---|---|---|
| C1 | Insert right here on the "No mark found" card | small, independent |
| C2 | F3 ignored marks per note, F4 comments/images find their page | needed by R3 (relocated To decide) |
| R1 | quiet pages, page size memo | independent of the sync |
| R2 | probes of unread pages | uses R1 |
| C3 | copies: model, occurrences in the sync, moved or copied, per-occurrence apply/drop | R3's sync on a hit is this sync |
| R3 | pool, relocation with sync, page count in `recheck` | after C3 (13.2.1, 13.2.2) |
| R4 | pages the plugin created | uses R2 |
| R5 | recognized texts kept, housekeeping by state and copies | after C3 (13.3) |
| Docs | design overview, host facts, CHANGELOG, both As built; Layer experiments removed (§12 Q3) | last |

Device test: §11 of this design and §8 of the copies design, on the one build at the end; after C3
a short check of copies alone (copies design §8.3, §8.4) is worth an intermediate build.

## As built

Branch `feature/review-speed-copies`, together with the copies design, in the order of §13.4.
`npm run check` passes after every step; the device test (§11) is open.

- **R1** `domain/quietPage.ts` as in §2.1 (`isQuietPage`, `quietSummary`). `readMarkerPage` takes
  the fingerprint on every read now (one `stat` of the index file, which is kept in memory), and
  with it the count of active entries of this page; a quiet page is remembered with an empty
  preview, logged as `quietPage` and timed as `page.quiet`. The equivalence test runs passes 1 and
  2 on every kind of mark with no textbox (nothing) and with one (a change, as control). The page
  size is asked once per note while the card is open (`pageSizeOf`, `forgetPageSizes`).
- **R2** `probeMarkerPage` (timed `page.probe`) and `readMarkerPage` share one reader with a `full`
  switch. The queue holds `{page, mode}` (`domain/manuscriptPages.ts` `CheckItem`,
  `openingQueue`); a page read in the foreground leaves the queue (`forget`); "changed since it was
  read" is said for checks only.
- **R3** The cache (`actions/manuscriptCache.ts`) keeps page numbers → fingerprint and a pool
  fingerprint → reading, capped at 2 × pages + 20. A reading is reused (`reuseReading`) only when
  - the page sync (now exported, `syncPenEditsWithPage`) changes nothing - otherwise the page is
    read in full, so new copies and moved entries show;
  - the reading's pen edits are exactly the active entries of this page now: a copied page has the
    same fingerprint as its original (the fingerprint takes the tag's entries whatever page they
    are recorded on, §13.2) but its own entries;
  - it can be moved to this page number (`relocatePreview`): not a page with comments or images,
    whose rows carry their page and paragraphs; those are read again.
  Timed as `page.relocated` when the reading came from another page number. `recheck` reads the
  note info and, with another page count, opens the card's pages again (`openCard`).
- **R4** `rememberWrittenPages` from the import (the pages it created), Outline apply (inserted and
  appended pages) and Clean up (the same); the aside area writes through those two. Written pages
  show as read with an empty preview and are probed first (`openingQueue`'s `written`).
- **R5**
  - Recognize again: `askRecognizeAgain` (status waiting, text and corrections kept, the asked
    occurrence marked `clearCorrection`), `storeTagReading` (a new text clears that correction; a
    failed or empty one keeps the earlier text and returns `keptEarlier`, which the Review shows in
    the status line).
  - Housekeeping: `droppedPenEditDays: 30`; lost entries only when `noteExists` says no (asked per
    note before the store's queue, `lostEntryNotes`), 30 days after `lostAt`.
  - Tagging again: `inheritedText`, applied inside the index write of `writeSidemark`; the
    strokes' earlier tags are read before `tagUserStrokes` replaces them. It works for both lasso
    buttons.
- **§13.3.1 differs:** a copy's recognized text is stored on every occurrence of its tag (written
  together by `storeTagReading`), so a copy never needs its original's entry; housekeeping keeps
  only the original's folder (strokes, picture) while a copy is kept (`penEditFoldersInUse`).
- **§8:** `useManuscriptReview.ts` stays one file (about 750 lines, under the limit); the opening
  became `openCard`, used again by `recheck`.
- **§12 Q3:** Layer experiments removed (button, `actions/` and `domain/layerExperiments.ts`, the
  layer write wrappers, the `RELEASING.md` line); `getPageLayers` and `PageLayer` stay for Report a
  problem.

## 14. Addition: specks, and the fingerprint without waiting (agreed with Tilman, 2026-12-01)

**Specks.** A tiny stroke - the pen touching the screen by accident - showed under To decide,
though it can't be seen and is no mark. Measured on the A5 X (Tilman's screenshot and report):
- an accidental touch: 5 × 5 px of ink (its drawn points 1–3 px);
- a dot written on purpose (the i in a tagged comment): 7 × 16 px in the host's rect;
- the smallest part of any mark is 8–10 px (`CROSS_MIN_SIZE`, `SHORT_STRIKE_MIN_WIDTH`,
  `SLASH_MIN_LENGTH`); the dots in a punctuation circle are taken by its caret's reading in pass 1,
  before To decide.

Rule (`domain/marks/toDecide.ts` `isSpeck`): a stroke whose drawn points fit in 6 × 6 px and whose
path is at most 12 px long (without points: the host's rect, which includes the pen's width, within
6 × 6). A refusal of specks only is not listed under To decide; the strokes stay on the page.
Passes 1 and 2 are unchanged. A period dabbed on its own may be a speck too: a lone dot is never a
mark. The quiet rule still counts specks as strokes (to keep it exact).

**The fingerprint without waiting.** The timings showed `page.fingerprint` up to 1.35 s: since R1 it
reads the pen-edit index, through the store's queue, so it waited behind writes (recognition
results). The fingerprint and the reuse check now read the index as the store last read or wrote
it (`peekPenEditIndex`), without the queue; every write of the plugin goes through the store, so
the copy is current.

Tests: specks in `__tests__/marks/toDecide.test.ts` (the measured dot is a speck; the i-dot, a
tiny scribble with a long path and a straight line are not; a speck on the text is not listed, an
i-dot is).
