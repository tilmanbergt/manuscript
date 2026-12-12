# Technical design: Page parts and To decide under the page

Status: **built** (§10 As built); approved by Tilman. Issue #91 (0.5.0). Screens: design board
"Seitenansicht – Teile und To decide" (https://claude.ai/artifact/LMyGc8or2nkjoWdHNwHEsV), rows
1–4; row 4 replaces the fixed To decide strip of row 2. Basis: `feature/page-workspace` with C2
built (`technical-design-consolidation-package-3.md` §11, 87edc52): `Change`, the `KINDS`
catalogue, `marks/assemble.ts`. Closes findings E and F of the page workspace review and design
G7 of `technical-design-page-workspace.md`, which was not built.

## 1. Requirements as decided

- **Readable minimum.** A page that doesn't fit shrinks in fixed steps, 100 / 90 / 80 %. 80 % is
  the minimum: one constant, its value confirmed on the device.
- **Parts instead of cutting off.** What doesn't fit at the minimum goes to a further part of the
  same page, cut after a whole line. The foot of a part says "▾ Below · n edits", the top of a
  later part "▴ Above"; a tap shows the other part. No scrolling.
- **Navigation stays ‹ Page › and ‹ Edits ›.** A page always opens at part 1. ‹ Edits ›, ‹ › in
  the panel and a tap on a To decide row show the part that holds the item. Apply page applies the
  whole page, parts it doesn't show included.
- **Grows back.** When the text changes (Drop, a text recognized, a To decide item done), the size
  is found again from 100 %. Not while Adjust or typing is open, so the page doesn't jump.
- **To decide under the page text**, every item: no "and n more", no unsure place beside its line.
  Each item is a small line with its kind (and number), under it the whole recognized text of
  tagged text in bold like all new text ("being read…" while it is read), its sign in the sign
  column. The list is part of the page: on a full page it moves into the next part with the text.
- **To decide panel** in the change panel's language: head, picture of a fixed height, the
  question, then the actions as text links in a fixed place above ‹ × ›. No page map: the item is
  marked on the page (its row's sign is filled).
- **Unsure place** (a change with `uncertain`): dashed sign until "Looks right"; it stays drawn
  as long as the card is open. Apply page applies it as shown (G3 unchanged).

## 2. The current state (7035fd2 / 87edc52)

- `PageBody.DrawnPage` measures every paragraph (`onLayout`, `onTextLayout`) and lowers `scale` to
  `scale × available / height`, down to `FLOW.minScale` 0.6. Past that, text, signs and the To
  decide block (absolute, at `textBottom + 12`) are drawn below the body. `scale` is set back to 1
  only when `preview.base` changes (page read again) or the page changes (`key={page}`).
- `pageDecide` lists at most 4 items (`more`), each one line of `summary · reason`, with a fixed
  row height (`DECIDE_ROW`), and keeps `placeOpen` items beside their line (`inline`, dashed "?").
- `EmptyPage` draws the same block a second time for a page without text.
- `ToDecideSide` is the old side column: `PillButton`s, `PageMap`, a 140 dp picture, labels in
  capitals; its parts stack without any rule for the height.
- A change's `uncertain` shows only in its panel ("Check the place: …"); its sign is solid.
- The pen text of a To decide item is not in the preview: `ReviewTab` reads it from
  `review.penStates` with its own `penTextNow`, a copy of `kinds/common.penTextOf`.

## 3. Design

### 3.1 One flow: text, then To decide

The page column becomes one flow, measured as today: the paragraphs, then (when there are items)
the To decide heading and one block per item. A page without text is the same flow with the hint
"No text on this page." as its first block, so `EmptyPage` goes.

Every block reports its place (`onLayout`) and lines (`onTextLayout`). `layoutOf` turns them into
`FrameLine`s as today, and To decide rows into `{top, bottom, key}` rows: their signs go into the
column (`columnSigns`, kind `decide`), a tap on a row opens the item (`pageViewHits` gets row hits
next to line hits).

### 3.2 Size: fixed steps

Pure, in `domain/pageView/flowLines.ts`:

```ts
FLOW.steps = [1, 0.9, 0.8]   // replaces minScale; the last one is the minimum
fitStep(measured: number, available: number, step: number): number   // the next step, or the same
firstStep(estimate: number, available: number): number               // where to start
```

- `firstStep` starts from an estimate, so most pages are drawn at their final size at once: the
  text's lines from `textPages.estimateLines` (reused, the help pages' estimate) at the body size,
  plus the gaps; the step is the largest whose estimate fits. Then the measured height decides
  (`fitStep`): too high and not at the minimum, one step lower. At most two more layouts.
- "Content changed" is a key over the paragraphs' texts and the To decide rows (`flowKey`). A new
  key, while no panel tool is open (the `locked` flag `ReviewTab` already has), starts again with
  `firstStep`: that is the growing back. While locked, the size stays; a text that grows then
  only adds a part.
- The page column stays hidden (`opacity: 0`) until the size is settled, so e-ink draws once
  (`requestEinkRefresh` after it, as today).

### 3.3 Parts

Pure, `domain/pageView/pageParts.ts`:

```ts
type FlowRow = {top: number; bottom: number};          // a drawn line or a To decide row
type PagePart = {top: number; bottom: number};          // in column coordinates
pageParts(rows: FlowRow[], available: number): PagePart[]
partOf(parts: PagePart[], y: number): number
```

`pageParts` cuts only between rows: as many whole rows as fit `available` (the body minus the
"▾ Below" line, and on later parts minus "▴ Above"). It reuses the greedy cut of
`textPages.pageRanges`; that loop moves to `fitRows(heights, viewport)` in `textPages.ts`, used by
both (no second copy). The gap before a paragraph counts with its first line, so a part never
starts with an empty gap.

Drawing a part needs no new layout: the column is drawn whole once, inside a box of the part's
height (`overflow: hidden`) and moved up by `part.top`. Signs and hits are filtered to the part
and moved by the same offset. So taps, signs and line hits keep their one measurement.

The part shown is state of `DrawnPage` (`useState`, starts at 0, lives as long as the page is
shown; `key={page}` resets it). An effect shows the part of the open item (`current`) when it
lies in another part; ‹ Edits › and the panel's ‹ › reach parts through that. The foot line
counts the changes and To decide items below the part ("▾ Below · 2 edits · 1 to decide") from
the signs it already has.

### 3.4 To decide rows with the whole text

`ToDecideItem` gets the text it waits to put in, filled once where the preview is assembled
(`marks/assemble.ts`, which has `penStates`):

```ts
newText?: {status: PenOperationStatus; text: string}   // noMark and placeOpen with a pen edit
```

It reuses `kinds/common.penOperationStatus` and `penTextOf`; `ReviewTab.penTextNow` goes and
reads `penTextOf`. `pageViewInputOf` passes `newText` and `words` on.

`pageDecide` (pure) becomes the row builder: every item, in reading order (by `rect.top`, items
without a place last), with

- `head`: kind and number ("Tagged text without a place · 6", "Unclear mark · caret or
  replace?", "Place not found · Replacement 4", "Comment without a paragraph"), from `summary`
  and the kind; the wording lives in `marks/markNames.ts` with the other names.
- `segments`: `TextSegment[]` as the page uses them: the new text `inserted` (bold), the
  placeholder of `kinds/common.placeholder` `muted` while it is read, the words at its place
  plain ("for "still felt thin"", "near "…""). Rendered by the paragraph renderer (`renderView`)
  so new text looks the same in the list and in the text.
- `sign`: as today (`signOfDecide`).

`inline` and `more` go, with `max` and `allRows`. In `reviewNav.navItems` the To decide items of
a page follow its changes (their order is the list's), so ‹ › goes down the page and then down
the list, as the eye does.

### 3.5 The To decide panel

`ToDecideSide.tsx` becomes `review/panel/DecidePanel.tsx`, built like `ChangePanel`:

| Zone | Content | Reused |
|---|---|---|
| Head | the row's sign (filled) and `head`; one line why (`reason`) | `MarkSign`, `partStyles` |
| Picture | handwriting (tagged text) or the mark's strokes, 110 dp | `PenText` (with Read as, Read again), `StrokeDrawing` |
| Question | unclear: the readings as `TextChoices`; place open / a reading chosen: Place in `EdgeControl` behind "Adjust…" as in the change panel | `TextChoices`, `EdgeControl`, the Adjust pattern of `ChangePanel` |
| Actions | Here · Select mark… · Insert here · Comment · Image · Ignore · ‹ Paragraph above / below › · Drop… — only those of its kind | `TextLink`, `DropConfirm` |

The actions are in their own block at the bottom of the panel body (`marginTop: 'auto'`), above
the panel foot, so they never move and never slide under it. Head, picture and question are all
of fixed height or a few lines, and stay in the upper two thirds; the panel body's height is
checked in the UI test for the largest case (unclear with four readings). The readings use
`TextChoices` (the one control for a choice of a few) instead of the board's ○/● list.

`PageMap` is no longer used by To decide; it stays for `NoteSide`. The actions' handlers and
`ReviewTab`'s wiring stay as they are; only the rendering changes.

### 3.6 Unsure place: "Looks right"

- `marginSignOf(change)` gets `dashed: true` for a change with `uncertain` that is not confirmed;
  `MarkSign` draws dashed signs already.
- The page text: React Native on Android has no dashed underline (`textDecorationStyle` is iOS
  only). The new text of an unconfirmed unsure change is therefore drawn bold in the muted colour
  instead of black; black once confirmed. (Deviation from board row 3, which shows a dashed
  underline; the dashed sign carries the meaning, the grey only says "not settled".)
- "Looks right" in `ChangePanel` (only when `uncertain`): kept in `useReviewOptions` as
  `confirmed: Set<string>` of change ids, and beyond the card in the kept choices
  (`reviewChoiceKeys.KeptChoice` gets `confirmed?: true`, keyed as nudges are). A page read again
  restores it like a nudge; an apply ends it with the change.

## 4. Files

| File | Change |
|---|---|
| `domain/pageView/flowLines.ts` | `FLOW.steps`, `fitStep`, `firstStep` (minScale goes) |
| `domain/pageView/pageParts.ts` | new: `pageParts`, `partOf` (~70 lines) |
| `domain/textPages.ts` | `fitRows` taken out of `pageRanges`, used by both |
| `domain/pageView/pageDecide.ts` | rows with `head`, `segments`, `sign`; `inline`, `more` go |
| `domain/pageView/pageViewInput.ts`, `pageViewModel.ts`, `pageViewHits.ts`, `pageFrame.ts` | pass `newText`/`words`; no inline decide signs; row hits; decide signs from rows |
| `domain/pageView/marginSigns.ts` | `dashed` for unconfirmed unsure changes |
| `domain/pageView/reviewNav.ts` | To decide after the page's changes |
| `domain/marks/toDecide.ts`, `marks/assemble.ts`, `marks/markNames.ts` | `newText`; row heads |
| `domain/reviewChoiceKeys.ts` | `confirmed` in `KeptChoice` |
| `screens/manuscript/review/PageBody.tsx` | one flow, steps, parts; `EmptyPage` goes |
| `screens/manuscript/review/DecideList.tsx` | new: the list blocks (moved out of PageBody, ~120 lines) |
| `screens/manuscript/review/panel/DecidePanel.tsx` | replaces `ToDecideSide.tsx` |
| `screens/manuscript/review/panel/ChangePanel.tsx`, `useReviewOptions.ts`, `ReviewTab.tsx` | "Looks right"; `penTextNow` goes |

`PageBody.tsx` (563) loses `EmptyPage` and `DecideBlock` and gains the steps and parts; it stays
under 600 lines. Help texts that mention "and n more" or the unsure place beside its line are
updated in the same change; CHANGELOG under Unreleased.

## 5. State

| State | Owner, lifetime | Key |
|---|---|---|
| step (size) | `DrawnPage`, while the page is shown | starts again on a new `flowKey` while not locked |
| part shown | `DrawnPage`, while the page is shown | 0 on a new page; follows `current` |
| `confirmed` | `useReviewOptions` (card) + kept choices (plugin memory while JS runs) | change id / choice key, as nudges |
| `newText` | derived in the preview, no state | — |

Nothing new is written to the note or to a file; stored formats don't change.

## 6. Side effects

- Pages that fit today at 60–80 % now come in two parts: more page turns on very dense pages,
  never smaller text than 80 %.
- ‹ › in the panel goes through To decide after the changes (today by place on the page).
- One to three layouts when a text changes, hidden until settled: one e-ink refresh as today.
- Apply page is unchanged; it may apply changes in a part not looked at (the foot line counts
  them).

## 7. Tests

Jest, pure (`__tests__/domain/pageView/`):
- `pageParts`: fits in one part; cut between rows only; a row higher than the part gets its own
  part; the gap goes with the next paragraph's first row; `partOf` at the edges.
- `flowLines`: `firstStep` picks the largest step that fits the estimate; `fitStep` goes one step
  down and stops at the minimum.
- `textPages`: `pageRanges` unchanged through `fitRows` (existing tests).
- `pageDecide`: every item listed, in reading order; tagged text with its whole text bold, the
  placeholder while read; unclear and place open with their words; no inline items.
- `reviewNav`: To decide after the page's changes.
- `marginSigns`: dashed for unsure and unconfirmed, solid once confirmed.
- `assemble`: `newText` from the pen states (ready, recognizing, corrected).

UI (react-test-renderer, `__tests__/ui/`):
- `pageBody`: a page too high at 80 % shows part 1 and "▾ Below · n edits"; the tap shows the rest
  and "▴ Above"; opening an item in part 2 shows part 2; a shorter text grows back; a page without
  text lists To decide in the same flow. The existing tests on `more` and the inline unsure place
  are replaced.
- `toDecide`: each kind's actions are present and below the question; the largest case fits the
  panel's height.
- `changePanel`: "Looks right" only for an unsure change; it makes the sign solid and survives
  the card closing.

Device only (issue #91, "Device test"): the minimum's readability, the number of layouts and the
refresh on a real full page, the keyboard over the panel.

## 8. Order

1. Pure parts: `fitRows`, `pageParts`, steps, `pageDecide` rows, `newText`, nav order (tests first).
2. `PageBody`: one flow, steps, parts; `DecideList`; `EmptyPage` out.
3. `DecidePanel`.
4. Unsure place: dashed sign, grey text, "Looks right".
5. Help texts, CHANGELOG; `npm run check`; device test.

Each step is one commit on `feature/page-workspace` with `Refs #91` and a "Device test: #91" block.

## 9. Quality (QUALITY-STANDARDS.md §9)

- [x] Agreed with Tilman (thread, board rows 1–4); the build waits for his go. Two deviations from
  the board are named: grey text instead of a dashed underline (§3.6), `TextChoices` instead of
  ○/● (§3.5).
- [x] Reuse: `pageRanges`' cut (`fitRows`), `estimateLines`, `renderView`/segment styles,
  `penOperationStatus`/`penTextOf`/`placeholder` from C2's `kinds/common`, `ChangePanel` parts
  (`PenText`, `EdgeControl`, `DropConfirm`), `TextChoices`, `TextLink`, `MarkSign` (dashed),
  kept choices for "Looks right". Removed duplicates: `EmptyPage`'s second block, `penTextNow`.
  New only where nothing fits: `pageParts` (rows across paragraphs, not characters of one text).
- [x] UI from `src/ui/` and `theme.ts`; no new element in `src/ui/` (the foot line is a
  `TextLink`).
- [x] Layers kept (pure logic in `domain/pageView/`); `PageBody` stays below 600 lines,
  `DecideList` and `DecidePanel` are new files; `ToDecideSide`, `EmptyPage`, `DecideBlock`,
  `minScale`, `inline`/`more` are removed with their tests.
- [x] State: §5.
- [x] Side effects: §6; life cycle: the part follows `current` in an effect of the mounted page;
  the step waits for a full measurement as today (`complete`), nothing waits on a layout that may
  not come (a missing `onTextLayout` keeps the fallback line of `layoutOf`).
- [x] Tests: §7; device steps in #91.
- [x] Principles: nothing is written before Apply; no text is hidden without a hint; calm (no
  scrolling, one refresh).
- [x] Host calls: none new; layouts at most three per text change, hidden until settled.

## 10. As built

On `feature/page-workspace`, four commits (`Refs #91`). As designed, with these differences:

- **Steps without hiding.** The column is not hidden until its size is settled: hiding it relies
  on a layout that may not come (§5 life cycle). The estimate (`firstStep`, through
  `estimateFlowHeight` in `flowLines.ts`) gets most pages right at once; a wrong guess redraws one
  step lower.
- **Parts by a window.** The page is drawn once in a layer that holds the whole column; a part is
  a clipping window over it, so taps keep the column's coordinates. To decide rows are tapped
  through `Pressable`s laid over the measured rows (not through `pageViewHits`, which is
  unchanged). The heading counts with the first row, so it never stays alone at a part's end.
  `fitRows` takes the gap before a row separately, counted only when a row before it is in the
  same part.
- **Rows.** `pageDecide.decideRows` names each row `summary · reason` (as the panel's head and the
  old row did) instead of new kind names in `markNames.ts`; the text under it uses the page's
  placeholder (`kinds/common.placeholder`) while it is read. `kinds/common.penTextNow` is the one
  place a pen text's status and text are read (`penTextFor` and the assembly use it).
- **Panel.** Place open shows its result line at once and its edges behind Adjust… (Done,
  Cancel), as a change does. Drop and Remove strokes are "Drop…" and "Remove strokes…". The
  base's `pageRects` (only the page map used them) are gone.
- **Looks right** is kept in `actions/reviewChoices.ts` under `placeKeyOf` (tagged text by its pen
  edit, a plain mark as its edges are), read by `useManuscriptReview.placeConfirmed`, not in
  `useReviewOptions`: so tagged text keeps it too, and `forgetChoices` ends it with an apply.
  `keepChoice` merges, so a later nudge keeps it. The page gets the unconfirmed changes as
  `unsure`; `marginSignOf` is unchanged.
- **Docs.** Help "The page" and "To decide", CHANGELOG, `design-overview.md`.
