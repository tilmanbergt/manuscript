# Technical design: Work on the page (edit in place, arrange in place)

Status: **approved** (§12, §13); build follows the order of §5. Issues #70 "Fix a change right on the page" and
#73 "Arrange the text right in the page view", built together in one feature branch. Screens:
design canvas "Manuscript – Page review" (https://claude.ai/artifact/7Jghxi8niDibnvkrN61fRc),
rows C (C1–C23), D1 and E1–E5; the sticky "Agreed" lists the decisions. Basis: the page view of
#6 (PR #68, `technical-design-page-review.md` §14–§19), read on its branch at `ad4c611`.

The page view becomes **the** Review: no List, no Outline tab. Everything that changes a word, a
paragraph or the order is done on the page, in one panel at the right.

## 1. Requirements as decided (short)

Screen and frame
- One header line: **Review · Files · Settings** (Settings becomes a tab; Outline goes).
- Footer: contents button (icon, bottom left), **‹ 3 / 12 ›**, **‹ Edits ›**, quiet link
  **Apply All Edits**, primary **Apply page 3** (or "Next page with edits: p ›" as today).
- Status line: "Note ›" (open the page in NOTE), "Read n ›", hints of the Files tab.
- The page has no frame and no grey; margins white. The left margin holds no signs any more; the
  text keeps 0.5 cm more white on its left than the first paper drafts (72 dp on the boards).
- **All signs in one column directly right of the text** (the textbox is invisible): changes
  (number or mark shape), "?" for an unsure exact place (dashed sign), comment, image.
  At most three per line and "+n" (as §17).

The panel (#70)
- Opens over the sign column, ≥ a quarter of the screen wide, full body height; its fields are
  in its upper two thirds (keyboard and writing area cover the bottom third; Tilman's rule for
  every screen). The keyboard does not shrink the view.
- Opens by tapping a sign, or a line (→ the line's first change). With several changes on the
  line, their signs are switches at the panel's top; no explanatory text.
- Content per kind: tagged text shows the handwriting image, a "Read as" field (underlined, grows
  with the text) and quick picks; marks show only what they do. **No "Reads" line**: the page
  shows the result. Controls are text links, not pills.
- **Adjust…** holds all fine tuning (place, start / end, a swap's two parts, capitals, also
  remove punctuation). It previews only the near context; **Apply** in Adjust changes the page
  view, **Cancel** leaves it.
- **Drop…** asks inside the panel (keep / erase handwriting, as today).
- ‹ › at the panel's foot step through the page's changes; › on the last one goes to the next
  page with edits and opens its first change.
- Comment and image signs open their item (read as, drop; image shown).
- Nothing is written to the note until **Apply page** / **Apply All Edits**. There is no
  "Accept": a change stands until dropped.

To decide (C23)
- Everything that needs a decision is listed **under the text**, "To decide on this page · not
  applied with Apply page": the text on the left, its sign on the right. Kinds: a to-decide mark,
  replacement without recognized text ("✎ not read"), numbered handwriting without a mark ("⑥?").
- Only exception inline: an **unsure exact place** (dashed sign beside its line).
- Linking text without a mark: tap the place on the page (one place = insert; first and last word
  = replace), preview, **Link it**.

Arrange (#73)
- A tap in the left margin opens the **paragraph panel**: heading level, status, Set aside,
  Move, Delete.
- The contents button opens the **contents** in the panel (files, headings, Set aside area); a tap
  goes to that page.
- **Moves happen at once**: ↑ Earlier / ↓ Later nudge by one paragraph with a preview; farther
  via the contents (pick the target, see the target page's preview); **Move here** writes a
  backup and changes the note. No planned moves, no "Apply n moves".
- Moves, set aside and level changes are **blocked while edits are open on the source or target
  page** (the panel says so and offers the Review of that page).
- Undo: optional (not in this design; backups exist, #11).

## 2. Findings: gaps and contradictions in the design, with a proposal

| # | Finding | Proposal |
|---|---|---|
| G1 | **Taps on words vs §16.** The page view only knows line breaks exactly; positions inside a line are estimated (the UI font is not the note's). §16 therefore moved all taps into the margins. "Link it" (C20/C21) needs taps on words. | Tap selects the **line** (exact by y). The panel then shows that line's words as tappable text (exact, from the text, not from drawn x); one word = insert before/after, two = range. Same interaction as Adjust's edge rows. No tap on drawn word positions anywhere. |
| G2 | **Stepping.** §18 removed stepping change by change ("no stepping through single changes"); C11 adds ‹ › in the panel. | Not a conflict: the footer steps pages (‹ Edits ›), the open panel steps the page's changes. `nextItem` (deleted in §18) comes back in a simpler form: within one page, then `pageWithEdits`. |
| G3 | **Unsure place and Apply page.** C23 says decisions are not applied with Apply page, but the unsure place stays inline. | The unsure place **is applied as shown** (the page is the preview; the dashed sign asks for a look). Today's "Here" button disappears. Agreed (§13 O1). |
| G4 | **Policy "preview and confirmation" vs immediate moves.** | Kept: the target page preview *is* the preview, **Move here** the confirmation, a backup of the touched pages before writing (as `applyOutlinePlan` does). ↑/↓ nudges only move the preview; nothing is written before Move here. |
| G5 | **What the Outline offered and the page does not yet.** Filters (With edits · Not final · Set aside), statuses at a glance, bring back from Set aside, linked-file sections, Clean up. | Contents rows carry the marks the Outline had (status glyph, "n edits"); Set aside is the contents' last entry (its paragraphs bring back by Move). Filters go: the contents is short, ‹ Edits › finds edits. Clean up stays in Settings → Layout. |
| G6 | **Unsaved input on page turn or Apply.** A "Read as" field or Adjust can be open when the user taps ‹ ›, Apply page or a tab. | While a field or Adjust is open, footer and tabs are disabled; Done / Cancel first. One rule, in the panel container. |
| G7 | **Dense pages.** The bottom "To decide" list needs room; a full page shrinks today. | If the page plus the list don't fit at the minimum scale (Tilman's readability limit, measured on device), the list collapses to one line "n to decide ›" that opens them in the panel. No scrolling (no `ScrollView`). |
| G8 | **No List as fallback.** The List was where a change could always be found, even when measuring failed. | A paragraph that can't be measured is drawn wrapped by React Native, its signs beside its first line (as built). Signs stay tappable, so every change stays reachable. Nothing else needs the List. |
| G9 | **Notes without headings or files.** The contents would be empty. | The contents then lists pages ("p. 3 · first words …"), the same rows. |
| G10 | **Cost of the contents.** The Outline scans the whole note (`scanTextBoxes`), slow on long notes. | Scan on the first opening of the contents or paragraph panel only, cached as today (`rememberOutline`). The page view itself never waits for it. |
| G11 | **Rollback.** Tilman may go back to 0.4.0 if the new version is unstable. | Every stored format stays readable by 0.4.0 (§4.3): the new link placement degrades there to "waiting for a mark", the dropped setting `review.mode` is simply unused. |
| G12 | **Help.** Help pages, cheat sheet and Getting started describe List, Outline and Show filters. | Help texts are rewritten in the last step (§10 S8); #16 (help pictures) stays separate. |
| G13 | **"Comment: put in the text…"** appears on some boards. | Belongs to #8 (0.5.0), not here. The comment panel offers read as and drop only. |

## 3. Strategy: cut cleanly, no back door

**Recommendation: cut.** List mode, Outline tab and the planned-move machinery are removed in
the same branch that brings the new panel; there is no setting or hidden switch to get them back.

- A switch keeps two Reviews alive: two navigations, two selection models, two sets of help
  texts, twice the device tests. That is exactly what the consolidation removed.
- The way back already exists and is safer than a switch: the previous release's `.snplg`. It
  works because of the rollback rule (§4.3) and because the plugin's data live in the note and
  the plugin folder, not in the plugin's code.
- The risk is handled before the release, not after: the work is on one feature branch, tested
  on the device at each stop (§10), then as a **beta** (Actions → beta) for a while before the
  release.
- What stays reachable without a back door: a page in NOTE ("Note ›"), every backup, the Files
  tab, Settings.

## 4. Architecture

### 4.1 What stays, what goes, what is new

| Today | Becomes |
|---|---|
| `domain/pageView/*` (model, lines, hits, signs, nav) | kept; signs move to one right column (`marginSigns` adds comment / image / dashed); `pageViewHits` gets line hits and left-margin hits |
| `review/PageBody.tsx` | kept, becomes the only body; draws the bottom "To decide" block |
| `review/useReviewNav.ts` | kept, simpler: no mode, current item = the panel's subject |
| `ChangeSide.tsx` (569) | split into `panel/ChangePanel.tsx` (layout) + reused parts `PenText`, `Handwriting`, `QuickPicks`, `EdgeControl` (→ Adjust), `DropConfirm` in `panel/changeParts.tsx` |
| `ToDecideSide.tsx` | `panel/DecidePanel.tsx`; its actions stay (Select mark ›, Insert right here, Comment, Image, Ignore, Drop) plus Link it |
| `NoteSide.tsx` | `panel/NotePanel.tsx`, unchanged inside |
| `outline/DetailsPanel.tsx` (418) | `panel/ParagraphPanel.tsx`: level (`LevelChoice`), status, Set aside, Move, Delete; info and filters go |
| `outline/ContentsColumn.tsx` | `panel/ContentsPanel.tsx`, the rows of `outlineContents.contentsRows` |
| `domain/outlinePlan.ts`, `outlineLayout.ts`, `actions/outlineApply.ts` | **kept as the engine**: a move is a plan of exactly one change, checked (`checkRebuild`) and applied (`applyOutlinePlan`) at once. `undoFor`, `undoLast`, `plannedSummary` go |
| `outline/useOutline.ts` | `useArrange.ts`: blocks, statuses, one-change apply; no plan list |
| `ReviewTab.tsx` (670) | `review/ReviewTab.tsx` ~250: page body + panel; List code (`HunkRow`, row sizes) goes |
| `ReviewModeBar`, `ToDecideList`, `NotesList`, `OutlineTab`, `ParagraphList`, `useOutlineView`, `review.mode` setting | **deleted** |
| `useManuscriptReview.ts` (741) | split first (#38, §5): reading, pen state, apply / drop |

New pure logic, all in `domain/pageView/` with Jest tests:
- `panelSubject.ts`: what the panel shows for a tap (sign, line, left margin, to-decide row,
  contents button) and where ‹ › go inside a page.
- `pageDecide.ts`: which items go under the text (kinds, text, sign), which stay inline (unsure
  place), and when the block collapses (G7).
- `lineWords.ts`: a line's words with their text offsets, for Link it and Adjust (G1).
- `movePreview.ts`: the target page's paragraphs with the moving one inserted, for
  `buildPageView` (the same model draws the preview; no second renderer).

### 4.2 State: one subject

`useReviewNav` holds `{page, subject}` with

```ts
type Subject =
  | {kind: 'change'; opId: string; tool?: 'adjust' | 'drop'}
  | {kind: 'decide'; key: string; tool?: 'link' | 'drop'}
  | {kind: 'note'; key: string}
  | {kind: 'paragraph'; uuid: string; tool?: 'move'}
  | {kind: 'contents'};
```

`subject === null` = panel closed. The panel container picks one of five panels by `kind`, and
`tool` is the inner step. G6's lock is `tool !== undefined || editing`. Page turns set
`subject` to null, except › on the last change (opens the next page's first change).

### 4.3 Data and rollback

- **Link it** stores on the pen edit `placement: {kind: 'text', textboxUuid, start, end, words}`
  (words = the chosen text, to check it is still there). The assembly turns it into an operation
  like an exact mark (`penEditPairing`). Unknown in 0.4.0 → read as no placement → the item
  waits for a mark there. `penEditModel`'s parser already drops unknown placements; a test pins it.
- **Unsure place**: no new data (the assembly's nearest place is used; G3).
- **Statuses**: unchanged (`blockStatusStore`).
- **Settings**: `review.mode` is no longer read or written; `outline.*` stays (heading levels,
  default level) under Settings → Outline, renamed **Structure**.

### 4.4 Drawing and geometry (A5 X, 994 × 1325 dp)

- Body = screen − header − footer. Text left edge 72 dp, sign column right of the text's right
  edge (8 dp gap), column width = panel width (≥ ¼ screen, 336 dp on the boards) so the page
  never jumps when the panel opens.
- Scale = min(available width ÷ text width, available height ÷ (page + decide block)). Below the
  minimum readable scale (device check D2) the decide block collapses first, then the page
  shrinks as today.
- Left-margin taps (paragraph panel) use the paragraph's measured top and bottom; no sign is
  drawn there (C14).
- Redraw after a change in the panel: the preview is assembled again in memory
  (`assembleMarkerPreview`, as today after a correction) and only changed paragraphs are measured
  again (the measure cache holds the rest).

### 4.5 Moves

1. Paragraph panel → Move: `checkRebuild` with a one-change plan; blockers (edits, unread,
   handwriting) are shown in the panel with "Review page n ›" — unread pages are read first.
2. ↑ / ↓: the plan's target moves one paragraph (`outlineContents.stepMoves`); the page view
   draws `movePreview` (same page) or the target page.
3. Farther: "Choose place…" opens the contents; picking an entry shows its first page with the
   paragraph at the entry's start; ↑ / ↓ fine-tune there.
4. **Move here**: `applyOutlinePlan` (save, backup, write); the Review reads the touched pages
   again and shows the target page.
5. Set aside and Delete… are one-change plans without steps 2–3; Delete asks in the panel.

## 5. Order with the remaining Review refactoring

1. **Finish 0.4.0 first.** PR #68 device test (last build `ad4c611`), merge, small 0.4.0 bugs, release
   0.4.0. The new Review is not squeezed into it; 0.4.0 is the rollback point (§3).
2. **Refactor without behaviour change, own PR on `main`:** #38 split `useManuscriptReview.ts`
   into `useReviewReading` (pages, queue, cache), `usePenEdits` (pen states, corrections,
   recognition) and `useReviewApply` (apply, drop, options), each ≤ 300 lines. The new panel
   needs exactly these seams; doing it first keeps the feature diff about behaviour. Device
   check: a short smoke test.
3. **Feature branch `feature/page-workspace`** with the stages of §10, device stop after each
   marked stage. Merge `--no-ff` only when all stages passed.
4. **Beta**, then release as **0.5.0** "Work on the page" (§12).

Independent and not blocking: #35 (logger, 0.4.0), #36, #40, #42. C2 of the consolidation is not
needed (the page view reads `ParagraphResult`, as §9 of the page-review design says).

## 6. Files (target sizes)

```
screens/manuscript/review/
  ReviewTab.tsx         container: PageBody + Panel, lock (G6)            ~250
  PageBody.tsx          page, right sign column, decide block, taps         ~420
  useReviewNav.ts       page, subject, ‹ Edits ›, › to next page            ~260
  useArrange.ts         blocks, statuses, one-change check / apply          ~250
screens/manuscript/review/panel/
  Panel.tsx             frame (top, close, ‹ › foot), picks the panel       ~120
  ChangePanel.tsx       sign switches, kind body, Adjust…, Drop…            ~300
  changeParts.tsx       PenText, Handwriting, QuickPicks, EdgeControl, DropConfirm (moved) ~380
  DecidePanel.tsx       to-decide actions + Link it                         ~260
  NotePanel.tsx         from NoteSide                                       ~270
  ParagraphPanel.tsx    level, status, set aside, move steps, delete        ~300
  ContentsPanel.tsx     contents rows, tap → page / move target             ~200
domain/pageView/  panelSubject.ts, pageDecide.ts, lineWords.ts, movePreview.ts (+ tests)
```

Deleted: `ReviewTab.tsx` (old place), `ChangeSide.tsx`, `ToDecideSide.tsx`, `NoteSide.tsx`,
`ToDecideList.tsx`, `NotesList.tsx`, `review/ReviewModeBar.tsx`, `outline/` (all but
`LevelChoice.tsx`, which moves to `panel/`), `domain/reviewLists.ts` if unused. `CountTabs` stays
(Settings, Textbox tools). Net: fewer lines than today.

## 7. Tests (Jest)

| File | Cases |
|---|---|
| `panelSubject.test.ts` | sign / line / left margin / decide row / contents → subject; line with three changes → first; ‹ › within a page; › on the last → next page with edits |
| `pageDecide.test.ts` | each kind under the text with its text and sign; unsure place stays inline; collapse when it doesn't fit |
| `lineWords.test.ts` | words of a line with offsets; punctuation; one word → insert place; two → range; across a line break |
| `movePreview.test.ts` | ↑ / ↓ inside a page, across the page start, into the Set aside area; heading not movable; target page preview |
| `penEditModel.test.ts` | `placement: text` round trip; an old parser view drops it (rollback) |
| `marginSigns.test.ts` | comment, image and dashed signs in one column, "+n" with mixed signs |
| `outlinePlan.test.ts` | the existing cases with one-change plans; removed functions' tests go |
| UI | `pageBody.test.tsx` (decide block, taps), `panel.test.tsx` (lock while editing, Drop asks inside) |

## 8. CHANGELOG (Unreleased)

- Changed: the Review is the page. Tap a sign or a line to see and fix a change in a panel at the
  right; fine tuning is under Adjust…. The List is gone.
- Changed: the Outline is part of the page: tap left of a paragraph for its level, status, set
  aside and move; the contents button at the bottom left jumps through the note. Moves happen at
  once, with a preview and a backup.
- Changed: open decisions are listed under the page's text and wait for you.
- Changed: Settings is a tab; Outline settings are called Structure.

## 9. Docs

`design-overview.md` (Review section, screens), `docs/dev/README.md` (files), help texts
(`helpTexts.ts`, Getting started, cheat sheet captions), `technical-design-page-review.md` gets a
pointer to this design. This design gets an As built section at the end.

## 10. Stages (one commit or a few each, `npm run check` green)

| Stage | Content | Device stop |
|---|---|---|
| S0 | (own PR, §5.2) #38 split of `useManuscriptReview` | smoke test |
| S1 | Layout: one sign column right, left margin free, panel frame with `Subject`, line taps, panel shows today's sides unchanged | **D1** layout, scale, tap targets |
| S2 | ChangePanel: sign switches, PenText / Read as, Adjust… with preview, Drop… inside, ‹ › and › to next page | **D2** fixing a page end to end, keyboard |
| S3 | Decide block under the text, unsure place dashed, collapse; DecidePanel with today's actions | |
| S4 | Link it (`lineWords`, placement `text`, pairing) | **D3** link, apply, rollback check on 0.4.0 |
| S5 | Comment and image panel; List, ReviewModeBar, NotesList, ToDecideList deleted | |
| S6 | ParagraphPanel and ContentsPanel; one-change moves, set aside, delete, level, status | **D4** moves with backup, blockers |
| S7 | Outline tab deleted, Settings as tab, Structure | |
| S8 | Help, docs, CHANGELOG, As built | **D5** full run on a real chapter, then beta |

## 11. Device checks

- **D1** Sign column and panel width on the A5 X; line taps land on the right line; left-margin
  taps don't open by accident.
- **D2** Keyboard covers only the bottom third; the panel's field stays visible; e-ink refresh
  after Done is calm.
- **D3** Link it on a real page; install 0.4.0 over it and open the note: no error, the item waits.
- **D4** Move one paragraph ↑, across a page, into Set aside and back; backup written; blocked
  while edits are open.
- **D5** Minimum readable scale (G7); one chapter reviewed only with the page.

## 12. Decided

All points of §1 (Tilman, 2026-12-09, canvas sticky "Agreed", C9–C23, D1, E1–E5).
Release (Tilman): both issues are 0.5.0 "Work on the page"; the Obsidian round trip moves to
0.6.0, marks and tagging to 0.7.0.

## 13. Decided after review

Tilman (2026-12-09) agreed to all proposals:
- **O1** An unsure exact place is applied as the page shows it with Apply page (G3).
- **O2** The Outline filters (With edits, Not final) go; the contents rows show status and edits (G5).
- **O4** The Settings tab "Outline" is called **Structure**.

## 14. As built

Built in five steps instead of eight; what was left out waits for its own issue.

- **S0** (#38, `feature/review-split`): `useManuscriptReview` keeps reading and composes
  `review/usePenEdits.ts`, `review/useReviewOptions.ts`, `review/useReviewWrites.ts`; its
  interface is unchanged.
- **S1** One frame for the page (`domain/pageView/pageFrame.ts`): no page border, text cut to its
  bounds, one sign column right after the text (`columnSigns`, three at most and "+n"), the panel
  from there to the right edge (30 %). Line taps open the line's first change (`lineHit`).
- **S2** `review/panel/ChangePanel.tsx` with `changeParts.tsx`: sign switches for the line's
  changes, Read as in place, Drop… inside, Adjust… with edges, capitals, punctuation. Adjust is a
  **live preview**: every step changes the page at once, Cancel reverts the nudges and options
  made since Adjust… opened, Apply keeps them. List mode, `ReviewModeBar`, `ChangeSide`,
  `ToDecideList`, `NotesList` and `domain/reviewLists.ts` are gone.
- **S3** To decide under the text (`domain/pageView/pageDecide.ts`, at most four rows and
  "and n more"), opened in today's `ToDecideSide`. Kept simple on Tilman's word ("don't
  overengineer the to decide part"): **O1 is not built**, an unsure place still needs Here in its
  panel; it shows a dashed sign in the column. **Link it** (C20/C21) is not built: Select mark and
  Insert right here stay.
- **S4** `review/panel/ParagraphPanel.tsx` (left-margin tap: status at once; level planned,
  checked and applied in the panel; LevelChoice for subheadings) and `review/panel/ContentsPanel.tsx`
  (☰ in the footer; `domain/pageView/contentsList.ts`, pages by first words without headings;
  paged with Earlier / Later, no scroll view; rows show edits, not status yet). The Outline tab and
  its views are deleted; Settings is the third tab, its first sub-tab "Structure"; Clean up layout
  is planned and applied in Settings → Layout. `useOutline` stays as the engine: a clean up
  replaces the plan, a new change after an apply starts a new round.
- **After the first device test** (Tilman): the page no longer copies the textboxes' places. It
  is one column of text (`domain/pageView/flowLines.ts`): same left edge, same width, even gaps,
  wrapped by the view itself with the note's own line breaks, sizes relative to the page's body
  text (headings larger), a full page shrinks once to fit. The signs follow the lines the text
  layout reports (`onTextLayout`). The native measuring of the page view is gone; the text can no
  longer run under the panel or leave the left edge uneven.
- **Not built (Tilman: can come later)**: moving paragraphs (E1–E5), Set aside, Delete. The
  engine (`outlinePlan`, `outlineApply`) still has them.
