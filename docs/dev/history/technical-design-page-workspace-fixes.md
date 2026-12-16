# Technical design: Fixes for the page workspace

Status: **built** (As built at the end). Basis: `feature/page-workspace` at `8c80f9f`
(PR #78), design `technical-design-page-workspace.md`. Found while walking through every flow of
the new Review page. Each fix below is small and stands alone; they can be built in any order,
one commit each. Issue: #84 (one issue for all fixes, Tilman's choice).

Open and **not** part of this design (they need a decision or a UI design first): a full page cut
off at the bottom (scroll or collapse, design G7), the To decide panel in the new panel language
and the unsure place, moving and Set aside (#77, #61).

Overlap: the thread working on `feature/page-workspace` fixes "Adjust loses its state" and #82
(plain-mark adjustments outlive the card). F2, F3 and F5 touch the same hooks; build them after
that work is merged into the branch, or in the same thread.

| # | Fix | Files | Size |
|---|---|---|---|
| F1 | Empty page: To decide and notes reachable | `PageBody.tsx` | S |
| F2 | Drop's question stays until answered | `ReviewTab.tsx`, `usePenEdits.ts` | S |
| F3 | Nothing typed or adjusted is lost on close | `ScreenFrame.tsx`, `ManuscriptScreen.tsx`, `ReviewTab.tsx`, `usePenEdits.ts` | S |
| F4 | Type the text while it is still being read | `changeParts.tsx`, `ToDecideSide.tsx`, `usePenEdits.ts` | S |
| F5 | Apply page reads only the pages it changed | `useManuscriptReview.ts`, `useReviewWrites.ts` | M |
| F6 | A chosen level never waits unseen | `ParagraphPanel.tsx` | S |
| F7 | Small things: texts, order, sign places, scale | several | S |

## F1 Empty page: To decide and notes reachable

**Failure.** A page without textboxes but with something to decide (tagged text without a mark,
the typical "Insert right here" case; a comment or image, which on such a page is a "without a
paragraph" item) shows only "No text on this page." (`PageBody`, `paragraphs.length === 0`
returns `Centered`). No To decide block, no sign, and `renderPanel` is never called, so even a
subject opened by ‹ › draws no panel. ‹ Edits › counts the page as one with edits and lands there.

**Fix.** `PageBody` returns `Centered` only when the page also has nothing to decide and no notes.
Otherwise it draws `EmptyPage`:
- the line "No text on this page." at `FRAME.textTop`,
- the `DecideBlock` below it, with **every** To decide item as a row, the unsure places
  (`placeOpen`) included, since there is no line to sit beside,
- the panel via `renderPanel(flowFrame(room))` with `textBottom` = the hint's bottom.

`pageDecide` gets a flag `allRows` for this case (pure, tested).

**Impact.** None negative: only a page that today is a dead end changes. Notes on an empty page
are already To decide items (`noParagraph`), so no new kind of row is needed.

**Tests.** `pageDecide.test.ts`: `allRows` lists unsure places as rows. `pageBody.test.tsx`: empty
page with one item shows the block and opens the panel on tap.

## F2 Drop's question stays until answered

**Failure.** `ReviewTab` clears `pendingDrop` and `droppingNote` in an effect on `view`. `view`
is new whenever `penStates` is: every recognition result, and every background check, because
`mergeChecked` always returns a new object. Showing a page starts a check of it, so "Drop…"
can close itself about a second after it was tapped.

**Fix.**
1. Remove the `[view]` effect. The question already closes when its subject goes (`openKey`
   effect; `useReviewNav` clears a subject whose item is gone).
2. `PendingDrop` keeps only title, page and the subject's key; the `DropItem`s are taken from the
   item **as it is when Drop is confirmed** (`dropItemOfOperation(selected.operation)` /
   `dropItemOfToDecide(decided.item)`), so a page read again meanwhile can't drop old numbers.
3. `mergeChecked` returns `current` unchanged when no state differs (status, text,
   correctedText, edges), so an unchanged background check doesn't redraw the page.

**Impact.** None negative. `dropItems` reads the page fresh anyway and deletes only strokes still
there. Fewer redraws (3.) also means fewer e-ink refreshes.

**Tests.** `panel.test.tsx`: Drop asked, then a new `view` with the same item: question stays;
item gone: question closes. A pure helper `samePenStates(a, b)` with Jest cases.

## F3 Nothing typed or adjusted is lost on close

**Failure.** While "Read as", Adjust… or Drop is open, the tabs, page turns and Apply wait
(`reviewBlocked`), but the header's Close and the top line's "Note ›" don't: the card closes and
the typed text is gone. Separately, a tagged text's nudges are stored 500 ms after the last tap
(`usePenEdits.nudge`); on unmount the timers are cleared, not run, so the last nudges are lost.

**Fix.**
1. `ScreenFrame` gets `closeDisabled?: boolean`; `ManuscriptScreen` passes `reviewBlocked`.
   "Note ›" in `ReviewTab` is disabled while `locked`. Same rule as the tabs: finish with Done /
   Apply or Cancel first.
2. `usePenEdits` keeps the edges waiting to be stored per id (`pendingEdges`), and gets
   `flushEdges()`: stores every waiting one at once. It runs when Adjust… ends (Apply or Cancel;
   `ReviewTab` calls it when `adjusting` turns false) and on unmount, instead of `clearTimeout`.

**Impact.** Close is grey while a field is open: one tap more (Done or Cancel) to leave. The
ErrorBoundary's close is not affected, so a crash can always be left. A write started on unmount
can in theory be cut off if the host ends the JS context at once; with 2. on Adjust's Apply this
only matters for a close straight out of Adjust, which 1. now prevents.

**Tests.** `usePenEdits` hook test: nudge, unmount within 500 ms → `setPenEditEdges` called with
the last edges. `panel.test.tsx`: Close disabled while editing.

## F4 Type the text while it is still being read

**Failure.** "Read as" can't be tapped while a tagged text is `recognizing` or `waiting`
(`PenText`, `disabled={… pen.status === 'recognizing'}`; `penStatusOf` maps waiting to
recognizing). A text that is never read (#79) can't be typed by hand either. The To decide panel
has no "Read again". And a hidden bug: the recognition queue reports its result built from the
state **before** it started (`{...before, status: 'failed'}`, or the stored entry read before a
correction was written), which would overwrite a correction made meanwhile.

**Fix.**
1. `PenText`: the text is tappable in every status except while `busy`. While it is being read,
   the placeholder says "Being read… (tap to type it)".
2. `usePenEdits`: `correct()` on a pen edit that is `waiting` or `recognizing` remembers the id
   (`correctedWhileReading`). When the queue reports that id, the in-memory `correctedText` is
   kept and the id forgotten. A correction is already "ready" for Apply whatever the status
   (`penOperationStatus`).
3. `ToDecideSide` passes `onRecognizeAgain` to its `PenText` (`review.recognizeAgain`), as the
   change panel does.

**Impact.** The recognition still runs in the background and takes its time, but its text no
longer replaces what was typed (the correction always wins; review-speed §6.1 already keeps a
correction over a new reading). "Read again" on a typed text keeps the typed text, as today in
the change panel. No change to stored data.

**Tests.** `usePenEdits` hook test: correct while recognizing, then a failed result → correction
kept. `PenText` render test: tappable while recognizing.

## F5 Apply page reads only the pages it changed

**Today.** After any apply, `applyPlans` calls `rereadAll()`: it stops the checks, resets every
choice (`resetOptions`) and reads **every page read so far** in the foreground, one after the
other, with `loading` on. Each read is `readMarkerPage(..., {reuse: true})`: the page's elements
are read (`page.getElements`) and fingerprinted, and an unchanged page keeps its analysis. So the
old fingerprint principle (technical-design-manuscript-cache.md §2, §4) is in use, but for
every page, blocking, and with all choices thrown away. Working through a chapter page by page
pays this after every page.

**Fix.** Use the same fingerprint check, but only where needed and in the background:
1. After the apply, `readNoteInfo()`: if the page count changed (a marker apply doesn't insert
   pages today, `markerApply` has no `insertNotePages`, but the guard is cheap), fall back to
   today's `recheck()`.
2. Otherwise read **the applied pages** in the foreground, fresh (`reuse: false`; they changed for
   sure, and `forgetPages` has dropped their cache already).
3. Put every **other** read page into the background queue as a `check`
   (`enqueue(..., mode 'check')`): fingerprint compare, unchanged keeps its analysis, changed is
   read again and replaces its list (`onCheckedRef`, as on opening the card).
4. No global `resetOptions()` after an apply: choices are cleared only for pages whose analysis
   is new. `read()` calls `pageRead(page)` only when the read was **not** reused, and
   `onCheckedRef` already calls `forgetOperations` for a page found changed. This also fixes
   "Here" on an unclear plain mark (`options.chosen`) being lost on every other page with each
   Apply page.
5. `rereadAll` stays for a calibration change and Settings → Refresh preview (everything new on
   purpose). `recheck` (after a level change or Clean up) gets the same treatment as 2.–4. when
   the page count is unchanged: the pages the Outline apply touched in the foreground, the rest
   as checks.

**Impact.**
- Faster: one page read after Apply page instead of all read pages; the card is usable as soon as
  the applied page is read.
- For a moment the other pages show their cached state until their check runs. That is the
  existing rule "show from the cache, act on fresh reads" (review-speed): Apply and Drop read
  their page fresh anyway, so nothing is applied from a stale reading.
- A page that did change in the meantime (only possible from outside the card) is found by its
  check and its list updated, with the existing status line.
- Choices on unchanged pages now survive an apply. They belong to operations whose ids stay
  (reused analysis), so they still point at the right mark. #82's kept choices still restore the
  rest.

**Tests.** A pure helper `afterApply(readPages, appliedPages)` → `{foreground, checks}` with
Jest cases (applied page only; Apply All; applied page not read before). `manuscriptPages`
cases unchanged. Device: timing of Apply page on a 20-page note before / after
(`review.apply`, `page.read` in Details → Speed).

## F6 A chosen level never waits unseen

**Failure.** In the paragraph panel a new level is planned (`outline.setLevel`) and only written
with the panel's Apply. Closing the panel, turning the page or tapping another paragraph leaves
the plan in `useOutline`. The next Apply (of another paragraph's level) applies it too, and
Settings shows "Apply 1 change" for something not on screen. A blocker ("Not yet: page 4 has
edits") has no way to that page.

**Fix.**
1. `ParagraphPanel` cancels its own planned level when it goes away or its paragraph changes
   (effect cleanup: `outline.undo(block.key)` if a level change for that key is planned and no
   apply is running). Only that key's level change goes; a Clean up planned in Settings stays.
2. The blocker line gets "Review page n ›" (`onReviewPage(page)` from `ReviewTab`, which shows
   that page).

**Impact.** A level chosen but not applied is gone when the panel closes. That is the intent: a
change waits only where it can be seen. Following "Review page n ›" also closes the panel and so
forgets the level; the user picks it again after that page is done. Said in the hint: "Apply or
drop page 4's edits, then choose the level again."

**Tests.** `panel.test.tsx`: plan a level, close → `undo` called; while applying → not called.

## F7 Small things

- **Texts.** `CHANGELOG.md` Unreleased: remove the List · Page switch, "Outline ›" and "Show on
  page ›" lines (they describe the state before the page workspace) and say Adjust… changes the
  page at once and Cancel takes it back (as built). Status after Select mark: "Mark found: its
  change is open." instead of "the change is in the list now". Help texts checked for the same
  words. No impact.
- **Order in the To decide block** = the order of the panel's ‹ › (top to bottom on the page,
  items without a place last): `pageDecide` sorts by `rect.top`. No impact.
- **Signs without a paragraph.** A note whose paragraph is not on the page, and a To decide item
  with no textbox on the page, get their sign at a y in page pixels (`placeMarginSigns`), which
  is wrong in the flowed view. They go beside the nearest paragraph instead, as To decide items
  already do. No impact.
- **Scale grows back.** `DrawnPage` only ever shrinks its scale. It starts again from 1 when the
  page is read again (a new analysis, not a new pen text or an Adjust step), so a page that got
  shorter after a drop or an apply is drawn full size again. Not during Adjust, so the page
  doesn't jump while nudging. Impact: one extra layout pass after a read.

## Order and device test

F1, F2, F4 first (dead ends and lost input), then F3, F5, F6, F7. One commit each, `npm run check`
green after each. Device test (one run on the CI build): empty page with tagged text; Drop…
on a page right after turning to it; Close while typing; type a long text while it is being read;
Apply page on page 3 of 20 (time it); choose a level and close the panel.

## Quality (QUALITY-STANDARDS.md §9)

- **Agreed:** Tilman's go on this design; scope F1–F7 only (full page, To decide panel, moving
  and a recognition timeout stay out, the last on his word).
- **Reuse:** `DecideBlock`, `flowFrame`, `pageDecide`, `checkOrder`, the background checks of
  `usePageChecks` and the fingerprint reuse of `readMarkerPage`, `TextLink`, `ScreenFrame`. New:
  `domain/penTextStates.ts` (two merge rules that had no home) and `afterWrite`.
- **UI:** only existing elements; Close uses `PillButton`'s own disabled state.
- **Layers, dead code:** pure rules in `src/domain/`; the old global re-read after an apply is
  gone, `rereadAll` stays for calibration and Refresh preview, where a full re-read is the point.
- **State:** `correctedMeanwhile` (pen edits hook, while the card is open, by pen-edit id);
  `edgeWrites` (same, flushed on Adjust's end and on unmount); `quietChecks` (review hook, until
  the page's next check, by page); `waitForMeasure` (page body, until the next text layout
  report). Choices keep their keys: operation ids of a reused analysis are unchanged.
- **Side effects:** pen-edit edges are written earlier (format unchanged); fewer page reads after
  an apply; the status line no longer says "changed" for pages checked after the card's own write.
- **Life cycle:** the nudge timers are flushed, not dropped, on unmount; the panel's level plan is
  undone in its effect cleanup. Deviation: growing back (F7) waits for a text layout report; a
  font size change always changes the layout, and without a report the page simply stays at full
  size.
- **Tests:** Jest for `pageDecide`, `afterWrite`, `penTextStates`, `placeMarginSigns`; UI tests for
  the empty page, growing back, Drop's question, "Note ›", typing while being read, the nudge
  flush, the level plan. Device steps in #84.
- **Principles:** nothing new touches the note; Apply and Drop still read their page fresh.
- **Host and e-ink:** one page read after Apply page instead of all read pages; fewer redraws from
  unchanged background checks.

## As built

All seven fixes, one commit each, as designed, with these details:

- **F1** `pageDecide(items, {max, allRows})`; the rows are sorted by `rect.top` (F7) in the same
  function. `EmptyPage` in `PageBody.tsx`.
- **F2** `ReviewTab` takes the drop item from the open subject at confirm (`dropNow`).
  `mergeCheckedStates` (`domain/penTextStates.ts`) keeps the states object when a check brings
  nothing new. Test: `__tests__/ui/reviewTab.test.tsx`.
- **F3** `ScreenFrame.closeDisabled`; `usePenEdits.flushEdges` runs when Adjust… ends and on
  unmount. Tests: `__tests__/ui/usePenEdits.test.tsx`.
- **F4** `reportedState` keeps the edges always and the correction when it was typed while the
  text was being read; the placeholder says "Being read… or tap to write the text".
- **F5** `afterWrite(read, written, current)` in `domain/manuscriptPages.ts`; `useManuscriptReview`
  `afterWriteOf` reads the written pages fresh and enqueues quiet checks for the others (a change
  found there sets no status line). `recheck(shown)` after a level change or Clean up reads only
  the page shown in the foreground, since the Outline apply does not report which pages it
  touched; the rest are checked. `read()` clears a page's choices only when its analysis is new.
- **F6** The panel's effect cleanup undoes its block's planned level unless an apply runs.
- **F7** Notes without their paragraph on the page go beside the nearest paragraph. A page read
  again (`preview.base` changes) starts at scale 1; the next fit waits for a new text layout
  report.
