# Technical design: Page view in the Review (reading mode)

Status: **built** (R1–R6, §15 As built); checked against the consolidated code, adjustments in
§14. The page mode passed Tilman's device check; the measured time (P1) was not reported yet.
The navigation and the Outline links wait for their device check. Requirements: `claude/requirements-page-review.md`
(D1–D11), GitHub issue #6. Screens: design canvas
"Manuscript – Page review" (https://claude.ai/artifact/7Jghxi8niDibnvkrN61fRc). Basis: `main`
485c676, read for this design; §14 brings it up to the consolidated `main`. Builds on consolidation packages 1 and 2
(`claude/technical-design-code-consolidation.md`): `saveNote`, `TextChoices`,
`MARK_NAME`/`changeLabel`, `useBusyAction`. **Does not need C2** (§9).

## 1. Requirements as decided (short)

- Review gets a second mode **Page** next to **List**, remembered. The page view draws the page
  **after Apply, laid out anew**: the page's textboxes stacked again with the layout's gaps, so a
  paragraph that grows simply pushes the next one down (Tilman, 2026-12-09).
- New text bold, the place of removed text underlined, swapped words italic, "✎ being read" for
  handwriting not recognized yet, "?" and note signs in the margins, a thin bar beside changed
  paragraphs.
- Tap a change → List with it current; "‹ Page" back; the current change framed on the page.
- One footer in both modes: ‹ Page ›, ‹ Change ›, Apply All Edits, Apply page. The List loses its
  page strip and shows one page.
- ‹ Change › steps through changes **and To decide items** (Q1); ‹ Page › in List mode selects
  the new page's **first item** (Q2).
- Outline ⇄ Review only by named links; the Outline keeps "Open page n in the note".

## 2. What the code already gives

| Need | Already there |
|---|---|
| Each paragraph's text after Apply, with which change each new character comes from, and where each change is (also a pure removal) | `markerDiff.buildParagraphResult` → `ParagraphResult {segments (style, op), at[opId]}`; the preview holds it per textbox: `EditMarkerPreview.results[uuid]` (`markerAssembly.ts` l. 760) |
| The current change brought forward (bold underlined, or the gap underlined) | `markerDiff.focusResult` (styles `focus`, `focusPlain`) |
| Exact line breaks and word / letter positions in NOTE's text layout | native `TextboxMetricsModule.measureTextLayoutDetailed` via `supernote/textboxMetrics.measureDetailedTextLayout(text, width, fontSize, fontPath, calibration)` → lines `{start, end, top, bottom, baseline}`, words `{start, end, lineIndex, left, right, charEdges}`. The mark placement (`actions/markerMeasure.ts`) relies on it. |
| Stacking blocks with the layout's gaps | `domain/blockStacking.stackBoxes`, `pageLayout.DEFAULT_PAGE_LAYOUT` / settings layout (`blockGap`, `headingGap`, `textArea`) |
| Drawing a page to scale | `screens/import/PagePreview.tsx` (scale, page box) |
| Page reading, queue, per-page apply | `useManuscriptReview` (`pages[p].state`, `readPages`, `view.plans`), `ManuscriptScreen` primary/accessory |

## 3. Word positions: reliable and simple

The page view does not let React Native wrap the text. For each paragraph it asks the native
measurement (the same one the mark placement uses) for the result text at the textbox's width,
font size and font file. It then draws **each measured line as its own `Text`**
(`numberOfLines={1}`), absolutely placed at the line's measured top. So:

- **Line breaks and line heights are NOTE's**, exact, independent of the UI font.
- **Which line was tapped** is exact (by y).
- **Where in the line** comes from the measured word edges. The UI draws the line in its own font
  (the note's font file can't be used by `Text`), so its width differs a little. Each line reports
  its drawn width (`onLayout`); a tap's x is mapped to the measured line proportionally:
  `xMeasured = line.left + (tapX − drawnLeft) × measuredWidth / drawnWidth`. The error is a
  fraction of a word, and the hit rule (§4.2) takes the nearest change on the line.
- The **frame** around the current change uses the same mapping, so frame and tap agree.

Cost: one native call per paragraph (cached by `(text, width, fontSize, fontPath)`, so page turns
back are free). Device check P1 measures it.

**Fallback** if P2 shows taps landing wrong: the margin bar becomes the target. One small "›" per
line that holds changes, at the left edge; a tap opens that line's first change, and ‹ Change ›
walks the rest. The data needed (changes per line) is the same, so only the touch layer changes.

## 4. Data: the page as drawn

### 4.1 Additions to the preview (`domain/markerAssembly.ts`, `markerTypes.ts`)

- `EditMarkerPreview.newParagraphs: NewParagraphResult[]` — the paragraphs an insertion between
  paragraphs creates (today only hunks): `{opId, segments, afterUuid | null, beforeUuid | null,
  fontSize, fontPath, left, width}` from `InsertionDraft` and `newParagraphs` (already computed
  there for the list order).
- `EditMarkerPreview.kindOf: Record<opId, ReviewOperationKind>` — so the view can turn a swap's
  segments italic.

Nothing else changes in the assembly. A change inside a swap has `at = null`; its taps go to the
swap.

### 4.2 Pure model (`domain/pageView/`, new folder)

**`pageViewModel.ts`** — `buildPageView(input) → PageViewModel`:

```ts
type PageViewInput = {
  page: {width: number; height: number};
  layout: PageLayout;                     // settings, as Clean up uses it
  textboxes: Array<{uuid; rect: Rect; fontSize; fontPath?; bold?; region: 'text' | 'aside';
                    heading: boolean; text: string}>;   // reading order, original text
  results: Record<uuid, ParagraphResult>;
  newParagraphs: NewParagraphResult[];
  kindOf: Record<opId, ReviewOperationKind>;
  toDecide: Array<{key; rect: Rect}>;    // the item's rect on the page
  notes: Array<{key; kind: 'comment' | 'image'; paragraphUuid: string | null; rect: Rect}>;
};
type ViewParagraph = {id; uuid | null; opId?; segments: ViewSegment[]; left; width; fontSize;
                      fontPath?; bold; region; changed: boolean};
type ViewSegment = TextSegment & {op?: string; style?: 'inserted' | 'moved' | 'gap' | 'muted'};
```

- Paragraph text: `results[uuid].segments` if changed, else the original text. Segment styles:
  `inserted` → bold; op of kind swap → `moved` (italic); `muted` → the placeholder text
  **"✎ being read"** (one fixed string, so the measured width matches what is drawn).
- **Removal places:** for an op with `at` and no segment of its own, a zero-width `gap` mark at
  `at` (drawn as an underline under the space or the joining letters, `focusPlain`'s rule).
- New paragraphs go in after `afterUuid` (or before `beforeUuid`).
- `stackPageView(paragraphs, heights, layout, page)` → placements: **text-region** paragraphs in
  reading order with `stackBoxes` from the first paragraph's original top (or the text area's top),
  gap `headingGap` before headings, else `blockGap`; each keeps its own **left and width** (Apply
  keeps widths; only the vertical order is laid out anew). **Aside** paragraphs keep their rects.
  If the stack runs past the page bottom, `scale` shrinks so everything fits (never cut).
- Margin signs: a To decide item sits beside the paragraph its rect overlapped originally, at
  the same share of the paragraph's height (clamped), else beside the nearest paragraph by y.
  A note sits beside its paragraph's top (`row.at`), unplaced notes at their own y.

**`pageViewLines.ts`** — `toLines(paragraph, measurement) → ViewLine[]`: the segments cut to each
measured line (`textPages` already has the cut by range), plus per line the spans of each op
`{opId, left, right}` from the word / letter edges, and gap marks as `{opId, x}`.

**`pageViewHits.ts`** — `hitTest(view, lines, point, drawnWidths) → Hit | null`:
`{kind: 'change', opId} | {kind: 'decide', key} | {kind: 'note', key}`.
1. Margin signs first (44 dp squares).
2. The line under the point, ±8 dp. Among its op spans and gap marks, the one nearest in x
   (mapped, §3); a gap counts as ±12 dp wide.
3. No change on that line → the lines directly above and below (8 dp), then nothing.
4. An op inside a swap (no span of its own) → the swap.

All three are pure and tested with tables (§8).

### 4.3 Measuring (`actions/pageViewMeasure.ts`, new)

`measurePageView(paragraphs, calibration)` → `Map<id, NativeDetailedMeasurement>`, through a
module cache (LRU, 300 entries) keyed `text|width|fontSize|fontPath`. Calls run one after another
(the native module is ours, not the host's; no host queue needed). A paragraph whose measurement
fails falls back to `estimateTextboxHeight` and is drawn with React Native wrapping, without
taps inside it (its changes are reachable by ‹ Change ›). Font not readable: the measurement's
default typeface is used, as the mark placement does; the existing font warning covers it.

## 5. Screens

### 5.1 Files (`screens/manuscript/review/`, new folder; `ReviewTab.tsx` moves into it)

| File | Role |
|---|---|
| `ReviewTab.tsx` | container: header line (page, counts, section link, List · Page / ‹ Page), body by mode, passes the footer nav up; ~250 lines |
| `useReviewNav.ts` | shared state (§6): page, mode, current item, from-tap; persists mode |
| `ListBody.tsx` | today's lists (New text · Marks · To decide · Notes) + sides for **one page** (moved from `ReviewTab`, without the strip) |
| `PageBody.tsx` | measures, lays out, draws the page; tap → `nav.open(hit)` |
| `PageParagraph.tsx` | one paragraph: its lines as `Text`, styles, bar, frame |
| `MarginSigns.tsx` | "?" and note signs |
| `ReviewNavBar.tsx` | ‹ Page › ‹ Change › for the footer |

`ChangeSide`'s own ‹ › between changes goes. `ChipRow` loses its last user and is deleted
(consolidation B4 kept it only for this strip).

### 5.2 Drawing

- Page box as `PagePreview` (aspect ratio, scale to the body), white, thin border.
- Each line: `<Text numberOfLines={1}>` at `(left × s, (stackTop + line.top) × s)`, font size
  `fontSize × s` (min 6), nested spans: `inserted` bold, `moved` italic, `muted` grey,
  current op `focus`. Gap marks: a 2 dp underline `View` under the gap (mapped x), so a removal
  shows even where there is no space character.
- Bar: 3 dp at the left margin over the paragraph's height when `changed`.
- Frame: 1.5 dp border around the current op's span (mapped), padding 3 dp; drawn after the
  line's `onLayout`; until then the current op uses the `focus` style.
- Reading state: page box with "Reading page p…" only; no partial draw.
- One full e-ink refresh per page and mode change (`screenRefresh`, as today).

### 5.3 Tapping

`PageBody` wraps the page in one `Pressable`; `onPress` gives `locationX/Y` → page pixels →
`hitTest`. Result → `nav.open(hit, {fromTap: true})`, which switches to List with the item
current (list tab by kind: New text for a pen edit, Marks otherwise, To decide, Notes).

## 6. One navigation (`useReviewNav.ts`, `domain/pageView/reviewNav.ts`)

State: `{page, mode: 'list' | 'page', current: {list, key} | null, fromTap: boolean}`.
- `mode` is saved in the settings file (`review.mode`, `settingsModel` default `'list'`).
- **Page ‹ ›**: page ± 1 (all pages). In List mode `current` becomes the new page's **first
  item** (first change, else first To decide item, else first note; Q2); in Page mode none.
  An unread page is read first in the queue (`readPages([page])`).
- **Change ‹ ›**: pure `nextItem(items, current, direction)` over all **read** pages' changes
  **and To decide items** (Q1) in reading order: by page, then by place on the page (a change
  by its result position mapped to y, a To decide item by its rect's y). Notes are not stepped
  through (they aren't changes; they are reached by tap or in the Notes tab). An unread page
  between: the hook reads it, then steps on ("Reading page 6…" in the status line). In Page
  mode the step turns the page if needed and frames the item (a To decide item: its "?" sign
  framed); in List mode it selects the row and switches the list tab to the item's list.
- The strip's other parts find new places: **"Read n pages"** becomes a text link in the status
  line when pages are unread; **"Go to page n ›"** (open in NOTE) moves to the header line as a
  text link "Open in the note ›", in both modes.
- `ManuscriptScreen` footer: `ScreenFrame` gets `footerStart?: ReactNode` for `ReviewNavBar`; the
  accessory "Apply n edits" (all pages) is renamed **Apply All Edits**.
- After Apply of a page: Page mode redraws from the note; primary becomes "Next page with
  edits: p ›" (= Change › to the next page's first item), else Close.

## 7. Outline ⇄ Review

- `ManuscriptScreen`: `showPage` becomes `reviewTarget: {page, textboxUuid?, opId?} | null`;
  `reviewPage(page)` gets the optional ids. The Review sets `page`, and `current` to the op (or
  the paragraph's first op; in Page mode the paragraph's bar is framed when it has none).
- Outline panel (`outline/DetailsPanel.tsx`): info line links **Show on page ›** (new) ·
  **✎ Review its n edits ›** (exists) · **Open page n in the note ›** (today's "Go to page n ›",
  renamed).
- Review → Outline: `outlineTarget: {textboxUuid}`; `useOutlineView` opens the entry that holds
  the block and makes it the panel's subject. Header link text: "§ <heading> ›" when the Outline's
  blocks are already read (`useOutline` keeps them), else "In the Outline ›" (no extra scan just
  for the label). The List side gets "¶ n in the Outline ›".
- A tab tap never changes either tab's place.

## 8. Tests (Jest)

| File | Question | Cases |
|---|---|---|
| `pageViewModel.test.ts` | What is drawn, and where? | unchanged page; a paragraph grows and pushes the next; heading gap; new paragraph after / before; aside kept; overflow → scale; swap italic; muted placeholder; removal gap mark; To decide / note sign placement |
| `pageViewLines.test.ts` | Which op spans which part of which line? | op across a line break; gap at line start / end; two ops on one line; a measured fixture from a real device layout |
| `pageViewHits.test.ts` | What does a tap open? | on a bold word; between two ops (nearest); 8 dp below a line; margin "?"; note sign; plain text → null; op inside a swap → swap; proportional mapping with a narrower drawn line |
| `reviewNav.test.ts` | Where do ‹ › go? | across pages; unread page between → read request; first / last; To decide items in place order among changes; notes skipped; Page › in List → first item (change, else To decide, else note); after a drop the current item is gone → next |
| UI | `__tests__/ui/pageBody.test.tsx` | renders lines, tap calls `open`, reading state |

## 9. Relation to the consolidation and C2

- **After packages 1 and 2.** Uses their names and helpers, deletes `ChipRow` (B4 leaves it only
  here), and moves `ReviewTab` once instead of twice.
- **Independent of C2.** The page view reads only `results`, `newParagraphs`, `kindOf`, `toDecide`,
  notes and rects — the paragraph result already exists today. C2 must keep producing that
  contract (`ParagraphResult` per textbox with op ids); this design states it, and
  `pageViewModel.test.ts` checks the contract with fixtures. So the release plan's order
  (0.5.0: C1, C2, then the page view) can also run page view first if wanted.

## 10. Steps (one commit each, `npm run check` green)

1. **R1 Model.** `domain/pageView/` (model, lines, hits, nav) with tests. No UI.
2. **R2 Preview and measuring.** `newParagraphs`, `kindOf`; `pageViewMeasure` with cache; perf
   stages `pageView.measure`, `pageView.draw`. *Device stop 1 (P1, P2): a diagnostics button draws
   page 1's measured lines and logs times and drawn vs measured widths.*
3. **R3 Page mode.** `review/` folder, `PageBody`, `PageParagraph`, `MarginSigns`, mode switch and
   setting; tap → List; ‹ Page back; frame. *Device stop 2: read, tap, correct, back, apply.*
4. **R4 One navigation.** `useReviewNav`, `ReviewNavBar`, `footerStart`, List for one page, strip
   and `ChipRow` removed, "Read n pages" / "Open in the note" moved, Apply All Edits.
   *Device stop 3: ‹ Change › across pages with an unread page between and a To decide item.*
5. **R5 Outline links.** Both directions, rename of Go to page.
6. **R6 Docs.** Help (Review: List · Page, tapping, the signs), `design-overview.md` (Review
   section), CHANGELOG, this design to `docs/dev/history/` with As built.

Files stay under 1,000 lines; `ReviewTab` shrinks to the container.

## 11. CHANGELOG (Unreleased)

- Added: the Review's Page view — the page as it will read after Apply, changes quietly marked;
  tap a change to correct it.
- Changed: the Review steps with ‹ Page › and ‹ Change ›; the page strip is gone. "All pages"
  is now "Apply All Edits".
- Added: "Show on page" in the Outline; the Review links back to the Outline.

## 12. Device checks (open)

- **P1** Time of `measureDetailedTextLayout` for a page of ~10 paragraphs (target: under 300 ms
  in total, cached page turns instant).
- **P2** Drawn vs measured line width with the UI font; taps on short words (one or two letters)
  land right with the proportional mapping. If not → margin "›" targets (§3 fallback).
- **P3** The removal underline readable at e-ink contrast; the frame not confused with it.

## 13. Decided

- **Q1** (2026-12-09): ‹ Change › steps through changes and To decide items.
- **Q2** (2026-12-09): ‹ Page › in List mode selects the new page's first item.

## 14. Adjusted to the consolidated code

Checked against `main` after consolidation packages 1 and 2. The decisions above stand; these
parts change:

1. **Every textbox of the page.** The page reading keeps in `base.textboxes` only the textboxes
   that marks touch, and a quiet page (no marks, no pen edits) gets the empty preview with
   `base: null`. So `EditMarkerPreview` gets `pageText: PageTextbox[]` on **every** read page,
   quiet pages included: uuid, text, rect, font size and path, bold, heading (`headingRule.ts`
   from the block tag) and region (`noteRegions.ts`, aside after the divider), in reading order.
   It is taken from the page elements the reading already holds: no extra host call, no
   measuring. The cache keeps previews in memory only, so nothing migrates.
2. **Where new paragraphs go.** The assembly's `newParagraphs` holds only order and segments.
   `NewParagraphResult` gets its place from the `InsertionDraft`: `afterUuid` / `beforeUuid`
   (the textboxes above and below), `left`, `width` and the style's font. "Insert right here" as
   a new textbox (`here: 'newBox'`) keeps its own top and is drawn where the handwriting is, not
   stacked.
3. **Nothing to remove from the change side.** `ChangeSide` has no ‹ › between changes any more
   (its ‹ › move a change's edges), so §5.1's "ChangeSide's own ‹ › goes" falls away. `ChipRow`
   is still used only by the page strip and goes with it.
4. **Placeholders.** The assembly writes a pen edit not ready as a muted segment with a long text
   ("‹replacement ③ being recognized…›"). The page view draws one fixed text instead:
   "✎ being read" while it is recognized, "✎ not read" when recognition gave nothing.
5. **Taps on plain text.** The hit rule takes the nearest change on the line only within the
   line tolerance (8 dp) of it, so a tap on plain text opens nothing (requirements §2.4).
6. **Settings.** `PluginSettings.review = {mode: 'list' | 'page'}`, default `'list'`.

## 15. As built

- **Code.** `domain/pageView/` (`pageViewModel`, `pageViewLines`, `pageViewHits`, `reviewNav`,
  `pageViewInput`), `actions/pageViewMeasure.ts` (cache of 300 measurements, the note's page size
  read once per note), `screens/manuscript/review/` (`PageBody`, `ReviewModeBar`, `ReviewNavBar`,
  `useReviewNav`). `ReviewTab` stays in `screens/manuscript/` and became the container of both
  modes; `PageParagraph` and `MarginSigns` are parts of `PageBody.tsx`.
- **Data.** `EditMarkerPreview.pageText` (§14.1) on every page read; `newParagraphs` from the
  assembly; change kinds and recognition states are read from `operations`, not stored apart.
- **No diagnostics button** (R2's device stop): the page mode was tested directly; the timings
  `pageView.measure` and `pageView.layout` are in the Speed log.
- **Header line instead of status line.** "Read n pages", "§ <heading> ›" (or "In the Outline ›")
  and "Open in the note ›" are links in the Review's top line, in both modes. The List side has
  no own "¶ n in the Outline ›": the top line's link takes the selected change's paragraph.
- **Order of items** for ‹ Change ›: a change by its paragraph's place on the page and how far
  into the paragraph it starts; To decide items and notes by their rect.
- **After Apply of a page** the primary button is "Next page with edits: p ›" while another page
  has ready edits, else the apply of all; "Apply All Edits" is the quieter link.
- **Show on page ›** makes the paragraph's first change current (framed on the page); a paragraph
  without changes shows its page with nothing framed (no paragraph frame).

## 16. Margin markers instead of marks in the text

After the first device check (Tilman): frames and underlines drawn over the text were disturbing
and not always in the right place, since only line breaks and line heights are exact; positions
within a line are estimated from the UI font. So nothing is drawn over the text any more:

- A line with changes gets a short bar in the left margin. With one change the bar is its tap
  target; with two or more, numbered circles beside the bar, one per change, left to right as on
  the line (`lineChanges`). The current change's circle is filled, a lone bar thicker.
- Taps work only in the margin (`hitTest` with no lines: the nearest margin target within 22 dp).
  A tap in the text does nothing.
- "?" for To decide items moves to the right margin, beside the note signs, so the left margin
  holds only the change markers.
- New text stays bold, swaps italic, "✎" placeholders grey. A pure removal shows only by its
  marker; the proportional mapping (§3) and the frame are no longer used by the screen.


## 17. Margin signs: the note's numbers and the marks' shapes

Agreed with Tilman after the second device check, from the design canvas (artboards A8 and A9):
the bar and its circles 1, 2, 3 become one sign per change that says what the change is.

### 17.1 What the page shows

- **One sign per change** left of its line, in the order of the changes on the line, right
  aligned against the page; lines without changes stay blank. No bar.
- **Tagged text** (insert, replace, one letter, new paragraph): a circle with the **pen edit's
  number**, the one beside the mark on the note. Without a number "?", for "Insert right here"
  a dot.
- **Every other change** draws a small shape of its mark: Delete a strike, Delete letter a
  slash, Add space a caret with a cross, Punctuation a caret with a dot, Close up an arc (also
  for a close-up that joins lines), Join two arcs, Swap the transpose mark, Paragraph break the
  step mark. The reading keeps no difference between a plain strike and one with short lines at
  its ends, nor between the step mark and a < or >, so each pair shares one shape.
- **The current change** is filled: black circle or square, white number or shape.
- **More than three changes on a line**: three signs and "+n"; "+n" opens the first change it
  hides and is filled while the current change is one of them. ‹ Change › reaches every change.
- **A change that only removes text** (a gap mark) underlines the word on each side of its place;
  a place inside a word (a close-up) underlines that word once. At a paragraph's start or end
  only the one word there.
- A change that only puts in a space (Add space) counts as a place between words too: its sign
  and the underlined words beside it (the space itself takes no room on a line).
- A change over several lines has its sign beside its first line only.
- "?" for To decide and the note signs stay in the right margin; taps work only in the margins.

### 17.2 Code

- `domain/pageView/marginSigns.ts` (pure): `marginSignOf(operation)` → `{type: 'number', label}`
  or `{type: 'shape', shape}`; `signStrokes(shape)` → polylines and dots in a 22-unit square;
  `lineSigns(opIds, max = 3)` → the shown op ids and the hidden ones; `gapUnderlines(text, index)`
  and `underlineSegments(segments, ranges, offset)` for the words beside a removal.
- `pageViewInputOf` adds `signs: Record<opId, MarginSign>` from the preview's operations.
- `ui/MarkSign.tsx` draws a sign: the circle as today, a shape as thin rotated views (as
  `StrokeDrawing` draws handwriting), a dot as a small round view. No drawing library.
- `PageBody`: left margin 112 dp (three signs and "+n" at 26 dp each); sign i of k on a line at
  `-(6 + (k - i - 0.5) * 26)` from the page's left edge; underlined words by `underlineSegments`
  per drawn line, from the paragraph's gap marks.
- Tests: `__tests__/domain/pageView/marginSigns.test.ts` (sign per kind, order and "+n",
  underline ranges, segment cutting), `pageBody.test.tsx` adjusted.

## 18. ‹ Edits › instead of ‹ Change ›

Tilman: stepping through the changes of one page isn't needed once every change has its own
sign; what helps is getting to the previous or next page that needs a look. So the footer's
second pair is **‹ Edits ›**: the previous or next page with changes or To decide items (notes
alone don't count), in both modes. An unread page on the way is read first; when it has nothing
the step goes on (`pageWithEdits` in `domain/pageView/reviewNav.ts`, the waiting step in
`useReviewNav`). In the List the new page's first item becomes current, as with ‹ Page ›; a
change is chosen by tapping its row, and its sign on the page stays filled. ‹ Change › and its
step logic (`nextItem`) are gone. The primary "Next page with edits: p ›" on a page without ready
edits stays: without it the main button there would apply all pages.

## 19. A calmer frame

Tilman: the counts were repeated in five places and the page number twice. Now each thing is
said once:

- **Title line** (`reviewContext`): the rough overview of the note, "12 pages · 14 edits", plus
  "n to decide" while something is open. "Recognizing" and notes are left out.
- **Tabs**: Review without a count; Outline and Files keep theirs (other things). The List's tabs
  keep their counts, they are the list.
- **Footer**: the page pair's label is the page, "‹ 3 / 12 ›", then ‹ Edits ›.
- **Review top line** (`ReviewModeBar`): no page and no per-page counts; "Reading page n…" only
  while ‹ Edits › waits for a page. Short links: "Read n ›", "Outline ›" (no heading name, so
  `outlineTitleOf` is gone), "Note ›"; List · Page on the right.
- **Status**: the Review says nothing while there is nothing to say; hints that need the Files
  tab (new files, index.txt changed, files held back) stay. "All files are up to date" moves to
  the Files tab's idle line.
- **Primary**: "Apply page 3" instead of "Apply 4 edits on page 3"; the signs show how many.
