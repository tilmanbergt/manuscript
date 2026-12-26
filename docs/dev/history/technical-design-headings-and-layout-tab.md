# Technical design: headings keep their #s, titles after Clean up, one Layout tab

Status: built on `release/0.6.0`, waiting for the device test. Issues: #108 (headings turn back into paragraphs), #111 (NOTE titles
missing after Clean up layout), #112 (small stray marks block a heading change), #110 (one Layout
tab), #119 (edit a heading in the Review), #120 (contents at full height). Screen designs:
https://claude.ai/artifact/WHnq9Kbyc1zWQe1AGSK4NN, boards 9 to 11 (#119), 12 (#120) and 13 (#110). How this fits with the
rest of 0.6.0: `technical-design-0.6.0-together.md`.

Priority of this design (Tilman): reuse existing code and keep it maintainable. Every part below
extends a function that already exists; two new pure modules are small and tested.

## 1. Requirements as decided (Tilman, 2026-12-13)

- R1 **A heading always carries its `#`s in its text**, also at the default level. Whatever
  Manuscript writes as a heading gets them; headings without `#`s that a rewrite touches get them
  then. The level then survives Join, Split, typing and moving, because it is part of the text.
- R2 **Clean up layout puts the NOTE titles right**, as an option of its own ("Put the NOTE titles
  right on every page", on by default). Restore titles stays a button of its own.
- R3 **The checks stay as they are**, except: small marks standing alone somewhere on the page,
  away from the text, are not "handwriting in the way".
- R4 **Structure and Layout become one tab "Layout"**: one row per heading level with size, NOTE
  title and new page before (board 13).
- R5 **A heading's text is edited in the Review** (Tilman, 2026-12-25): under a NOTE title a textbox
  can't be edited on the page and takes no marks. The heading is chosen as usual (left margin); Edit
  works like correcting recognized text.
- R6 **The contents list uses the panel's full height** (Tilman, 2026-12-25).

## 2. Current state (`main`, 0.5.0)

- `domain/headingRule.ts` decides heading and level: `#`s, else the tag's mark `d`, else a linked
  record's level, else under a NOTE title. `relevel` gives a heading at the default level the
  mark `d` instead of `#`s. The mark lives in `userData` only.
- Everything that writes a new textbox without the old `userData` drops the mark: lasso Join and
  Split (`actions/textboxEdits.ts`, `insertText`) and, not yet checked, NOTE's own editing. A
  heading under a NOTE title someone made is lost once the textbox no longer lies under it
  (a Review apply shifts textboxes, not titles). After a lost mark our own title keeps the
  textbox a heading until the next `syncTitles` removes that title: the heading then vanishes on an
  unrelated apply (#108).
- `actions/titleSync.ts` `syncTitles` is called by `pageRewrite` after an Outline apply or Clean up.
  An error is only logged (`[PageRewrite] titles not synced`), and an error on one page stops the
  pages after it. Clean up syncs the pages from the first one it lays out. Only `#` and `##` get
  titles by default (#111).
- `actions/rewriteCheck.ts` `hasLooseHandwriting`: any stroke, shape or picture outside textboxes.
  The Outline blocks a rebuilt page with it (`HANDWRITING_IN_THE_WAY`); Clean up lists the page
  as "handwriting stays" (#112).
- Settings: `OutlineSettings.tsx` (tab Structure: default level, titled levels, Restore titles,
  Read the outline again) and `LayoutSettings.tsx` (tab Layout: margins, gaps, new page before,
  font, sizes, bold, Clean up). The stored settings keep these in `outline`, `layout` and
  `import.structure`.

## 3. Headings keep their #s (R1, #108)

### 3.1 The rule

`headingRule.ts` stays the one rule. Reading is unchanged (a mark or a title still makes a
heading, for notes written before). Writing changes:

- `relevel(text, level)` returns the text only: 0 drops the `#`s, any level writes its `#`s
  (`withHeadingLevel`). The `marked` result and the `defaultLevel` argument go.
- `fileHeadingText(text, level)` already gives a heading without `#`s its level's `#`s (the
  linked file's form). It is renamed `writtenHeadingText` and becomes the one function every
  writer uses: the file, Clean up and the Outline.
- The mark `d` is cleared whenever Manuscript writes a heading's text (`withHeadingMark(…, false)`).
  `parseBlockTag` keeps reading it (old notes; the release before reads new notes unchanged).
- The takeover of foreign NOTE titles keeps writing the mark (`planTakeover`): it runs on pages
  whose textboxes may not be measured again, where adding `# ` could make a textbox taller. Those
  headings get their `#`s the next time a level change, a move or Clean up writes them.

### 3.2 Where `#`s are written

| Writer | Today | New |
|---|---|---|
| Outline level change (`outlineApply.levelEdits`, also the Review panel's Level) | `#`s, or the mark at the default level | always `#`s (`relevel`) |
| Outline: headings without `#`s on the pages the plan rewrites | text unchanged | `#`s, as a level edit to the same level (§3.3) |
| Clean up (`cleanupApply`, `groupText` of a group) | text unchanged | `writtenHeadingText(groupText(group), head.level)` before measuring |
| Linked file write-back (`sourceExport.serialize`) | `fileHeadingText` | same function, new name |
| Import | `#`s | unchanged |
| NOTE title takeover | mark | unchanged (§3.1) |

### 3.3 Outline: reuse of the level edit

A heading without `#`s that the Outline rewrites is treated as a level change to its own level:
`levelEdits` already measures the new text in its level's style and gives `withLevel` the text,
style and rect; a grown one already makes its page be laid out again. So:

- `levelEdits(blocks, planned, pages)` adds, for each heading without `#`s on `pages`, an edit
  `{text: writtenHeadingText(text, level), style, rect}`. `pages` are the pages the first layout
  touches. If one of these edits grows its textbox, `layoutNote` runs once more with the new
  heights (pure, cheap). Pages the second run adds keep their headings as they are.
- `LevelEdit.marked` goes; `withLevel` always clears the mark.
- The apply's message counts only level changes the user planned, not these.

No new write path, no new measuring: the existing level edit carries it.

## 4. Small stray marks are not in the way (R3, #112)

New pure module `domain/strayMarks.ts`:

- `strayStrokes(strokes: Rect[], textboxes: Rect[]): Set<number>`: strokes are joined into groups
  when their rects lie within `GROUP_GAP_PX` (40) of each other; a group is stray when its
  bounding box is at most `STRAY_SIZE_PX` (80) in both directions and it lies at least
  `TEXT_GAP_PX` (40) from every textbox. Grouping keeps a short handwritten word, made of many
  small strokes, from counting as stray. The values are page pixels and are checked on the device.
- Only strokes can be stray; shapes and pictures are always in the way.

`actions/rewriteCheck.ts`: `hasLooseHandwriting(elements)` becomes `looseHandwriting(elements)`
returning `{inTheWay: boolean; stray: number}`. It uses `elementRect` (moved from
`actions/penEditReview.ts` to `supernote/` so both use one function) for the strokes and the
textboxes' `textRect`. Both callers use it:

- Outline (`checkRebuild`): blocks only on `inTheWay`; `RebuildCheck.stray` counts the stray
  marks left in place, and the check and the result say it with `strayNote(count)` ("2 small
  marks stay where they are"), built like `takeoverNote`.
- Clean up (`pageContents`): the page is listed as "handwriting stays" only on `inTheWay`.

## 5. Titles after Clean up (R2, #111)

- New setting `outline.cleanupTitles: boolean`, default true (`settingsModel.ts`; a settings file
  without it reads as true, the release before ignores it).
- `applyCleanup`'s `titles` callback: on → every page of the note; off → the pages from the first
  one laid out (today's behaviour).
- `syncTitles` goes on with the next page when a page fails, and returns `{added, removed,
  failed: number[]}`. `pageRewrite` passes `failed` back instead of only logging; Outline apply,
  Clean up and Restore titles add "Titles on page 3 could not be set: Restore titles tries again."
  to their message. No silent failure (`QUALITY-STANDARDS.md` §5).
- Whether #111 had one of the causes in §2 is still open (needs-info); the table of §6 shows the
  titled levels next to the sizes, so a `###` without title is visible.

## 6. One Layout tab (R4, #110)

| Today | New |
|---|---|
| `settings/OutlineSettings.tsx` (tab Structure) | `settings/HeadingsSection.tsx` (git mv): the level table, Bold headings, the level for a textbox under one's own title, Restore titles, Read the outline again |
| `LayoutSettings.tsx`: Page (margins, gaps, new page before), Text (paragraph and heading sizes, bold), Font, Clean up | Left: Headings, Page (margins, gaps). Right: Font, Clean up, Reset to defaults |
| `CleanupSection.tsx` | plus the checkbox "Put the NOTE titles right on every page" |
| `SettingsScreen.tsx` tabs Structure · Layout · … | Layout · Export · Calibration · Diagnostics · About; `SettingsTab` loses `'outline'`, `ManuscriptScreen` opens `'layout'` |

- The table is a column of `Row`s from `SettingsParts.tsx` with the existing controls: the size
  field `size(...)` (moved from `LayoutSettings` into `HeadingsSection`), `Checkbox` for title
  and new page. Column widths from `theme.ts`. No new UI element.
- Stored settings don't change: sizes stay in `import.structure`, titled levels in `outline`,
  breaks in `layout`. Reset to defaults resets layout and styles as today; the titled levels and
  the default level keep their own values (as today on the Structure tab).
- Texts that name "Settings → Structure" (`helpTexts.ts`, the message after a failed import title,
  README) say "Settings → Layout".

## 7. Edit a heading in the Review (R5, #119)

### 7.1 On the screen

`ParagraphPanel.tsx`, for headings: the text without its `#`s, below it **Edit**. A tap on either turns the
text into the field, with Done and Cancel, in the panel's upper part, clear of the keyboard. While it
is open the page and the other controls wait (`editing` in `ReviewTab`, as for recognized text).

Done writes nothing yet. The panel shows the new text, "Was …" and what Apply changes, with Apply and
Cancel, exactly as for a new level. Level and text can be planned together and go in one Apply.
Leaving the panel without Apply forgets both, as today for the level.

- Edits waiting on the heading: Edit is off, with the same hint as Level.
- Done with an empty field is off. Line breaks become spaces, typed `#`s at the start are dropped: the
  level is chosen below.
- Kinds: headings, and the title of a thinking page (#118), which carries our NOTE title too. Not a
  linked file's name: it stands for the file.

### 7.2 Reuse of the level edit

A level change already measures a new text, checks the pages, lays them out when the textbox grew, backs
up, writes the textbox in place and syncs titles. A new text is the same edit with another text:

- `outlinePlan.ts`: a planned change `{kind: 'text', key, text}`. `applyLevels` applies it before the
  level, `PlannedOrder` carries it, and `useOutline.change` keeps one text and one level per block.
- `outlineApply.levelEdits` becomes `headingEdits`: a block with a new level, a new text or both. Its text is
  `writtenHeadingText` (§3), so an edited heading always gets its `#`s.
- **The title over it is written anew.** `planTitles` keeps a title of ours that covers half its textbox,
  which is right for a moved heading but would leave a short title over a longer one, and NOTE may keep
  the old words in its table of contents. So the apply removes our title over each edited heading, and
  `syncTitles` adds it again. Titles of others are taken over as today.
- Links of thinking pages show section titles: `syncLinks` (#118) follows in the same step.

### 7.3 One field instead of two

The field with Done and Cancel exists twice, in `NoteSide.ReadAs` and `changeParts.PenText`, with small
differences (only one grows with its text). It becomes `ui/EditableText.tsx`, used by both and by the
heading panel.

## 8. Contents at full height (R6, #120)

`ContentsPanel.tsx` shows a fixed `ROWS = 12` and pages by itself. It uses `ui/PagedSection.tsx` instead:
header "Contents", rows of 40, ‹ › and "+n" from the shared header, as many lines as the measured panel
holds. `jumpTo` opens the part with the page shown, once per reading, so a tap on a line doesn't move the
list. The panel is a bounded column already (`panelBody`, `flex: 1`), so nothing else changes and the
paging code in `ContentsPanel` goes.

## 9. Files

| File | Change |
|---|---|
| `src/domain/headingRule.ts` | `relevel` writes `#`s; `fileHeadingText` → `writtenHeadingText` |
| `src/domain/outlinePlan.ts` | `relevelled` follows the new `relevel`; the `text` change (§7.2) |
| `src/actions/outlineApply.ts` | `levelEdits` with the pages' headings without `#`s, second layout run, `LevelEdit.marked` gone, stray count; `headingEdits` (§7.2) |
| `src/ui/EditableText.tsx` (new), `NoteSide.tsx`, `review/panel/changeParts.tsx`, `ParagraphPanel.tsx`, `useOutline.ts` | §7 |
| `review/panel/ContentsPanel.tsx` | §8 |
| `src/actions/cleanupApply.ts` | `#`s before measuring; `looseHandwriting`; titles option |
| `src/domain/sourceExport.ts` | the renamed function |
| `src/domain/strayMarks.ts` (new) | stray stroke groups |
| `src/actions/rewriteCheck.ts` | `looseHandwriting` |
| `src/supernote/elementRect.ts` (new, from `penEditReview.ts`) | one element rect |
| `src/actions/titleSync.ts`, `src/actions/pageRewrite.ts` | per-page failures returned |
| `src/domain/settingsModel.ts` | `outline.cleanupTitles` |
| `src/screens/manuscript/settings/*` | §6 |
| `src/domain/helpTexts.ts`, `README.md`, `CHANGELOG.md` | wording, Unreleased lines |

All files stay well under 1,000 lines.

## 10. Test plan

Jest:
- `headingRule.test.ts`: `relevel` writes `#`s at every level, also the default one; `writtenHeadingText`; reading a mark still works.
- `outlinePlan.test.ts`: a paragraph made a heading at the default level shows `#`s.
- `cleanupLayout.test.ts` / a Clean up check test: a heading without `#`s (mark or title) is laid out with `#`s and measured with them.
- `strayMarks.test.ts` (new): a lone dot is stray; a dot next to a textbox is not; a word of small strokes is not; an 81 px stroke is not.
- `rewriteCheck.test.ts`: `looseHandwriting` with stray and real handwriting, shapes and pictures.
- `pageRewrite.test.ts`: a failed title page is reported and the next page still gets its titles.
- `settingsModel.test.ts`: `cleanupTitles` defaults to true, an old file reads.
- `settingsTabs.test.tsx`: the Layout tab shows the level table; a title checkbox and a size change are kept; the Clean up option is kept.
- `outlinePlan.test.ts`: a new text alone and with a new level; undo; empty and multi-line texts, typed `#`s.
- `outlineApply` test: an edited heading keeps its tag and status, its title is removed and added again; one
  that grows lays its page out.
- `ParagraphPanel` test: Edit, Done, Cancel, leaving; off with edits waiting; not for paragraphs and files.
- `ContentsPanel` test: a tall and a low panel show as many lines as fit; it opens on the page shown.
- The existing tests of correcting recognized text and comments stay green with `EditableText`.

Device (issue sections "Device test"):
- A paragraph made a heading at the default level shows `# `; after lasso Split and Join it is still a heading.
- An old note with headings without `#`s: Clean up writes `#`s; the Outline writes them on the pages it rewrites.
- A heading change that grows the heading on a page with a lone dot is applied; the dot stays; a handwritten word still blocks.
- Clean up with the option on: every heading of a titled level has its title; Restore titles changes nothing afterwards.
- The Layout tab on the device: all controls reachable, nothing cut off.
- Edit a heading: the text on the page, the NOTE title over it and NOTE's table of contents show the new words;
  the same with one that grows to two lines; the keyboard doesn't cover the field.
- Contents of a long note fill the panel; ‹ › reach every line.

## 11. Quality (`QUALITY-STANDARDS.md` §9)

- Agreed: R1–R4 with Tilman on 2026-12-13, R5 and R6 on 2026-12-25; building waits for his go on this design.
- Reuse: one heading rule, the existing level edit and layout for the `#`s, one rect function, `takeoverNote`'s pattern for the stray note, existing settings controls. New: `strayMarks.ts` (no grouping of strokes exists in `domain/`).
- UI: only `src/ui/` elements and `theme.ts`; no new element.
- Layers and size kept; `OutlineSettings.tsx` is moved, not copied; `LevelEdit.marked` and the old `fileHeadingText` name are removed, no dead code.
- State: one new setting in the settings file, read on use; no new runtime state.
- Side effects: text of headings changes on the page (`# `), visible to the user and in linked files (they already get `#`s); heights can grow and lay a page out again, covered by the check; titles may be added on pages Clean up didn't lay out (option).
- Tests as in §10.
- Principles: every rewrite keeps preview, then backup when switched on; stray marks are never deleted, only left in place, and the check says so.
- Host calls: Clean up with the option reads every page once more for the titles (as Restore titles does today); the Outline's second layout run is pure.

## 12. Open points

- Default values of the stray thresholds (40/80/40 px): to be checked on the device.
- #111: the exact cause still needs Tilman's steps or a Diagnostic Data file.
- Lasso Join and Split still drop the block tag (status, link to the file): #113, built in the same step
  as this (`technical-design-thinking-pages.md` §5.6).
