# Technical design: NOTE titles taken over by Manuscript

Status: built 2026-12-08 on `feature/title-takeover` (see As built). Requirements: `claude/requirements-note-title-takeover.md` (R1–R7) in the claude.ai project.

Goal besides the feature: **one heading rule in one place**. Five places decided "is this textbox a heading, of which level" in slightly different ways (§1). The feature adds a new input (the tag's mark); instead of teaching five places, the rule moved into one pure function and the five call it.

## 1. What the code did before

| Where | Heading? | Level | Title covers a textbox when |
|---|---|---|---|
| `domain/outlineModel.ts` `headingLevel` | `#`s, else a linked record's level (legacy), else under any title | `#`s / record / `defaultLevel` | (from scan) |
| `actions/textboxScan.ts` | `#`s, else `classifyTextRole` (title **or style rules**); titles read only with an export setting on | `#`s only, 0 otherwise | the textbox's **middle point** is in the title |
| `domain/noteTitlesPlan.ts` `planTitles` | `#`s only (titled levels) | `#`s | **≥ half** of the smaller overlaps (`covers`) |
| `storage/docxExport.ts` | scan `role` (title or **style**) | `#`s, else **1** | (from scan) |
| `domain/sourceExport.ts` `serialize` (write-back) | text as it is; legacy record headings get `#`s back | record level | — |
| `actions/outlineApply.ts` / `cleanupApply.ts` | — | — | any title not ours on the page → **blocker** |

Level changes called `withHeadingLevel(text, level)`, which only adds or removes `#`s: ¶ on a heading under a user's title changed nothing (the title stayed, the next read found a heading again).

## 2. The heading rule (`domain/headingRule.ts`, pure)

`headingText.ts` stays the one place for the Markdown syntax; the rule built on it is its own module.

- `headingLevel({text, tag, underTitle}, {defaultLevel, recordLevel?})` → 0–3. First match: `#`s; the tag's mark `d`; a record made before headings kept their `#`s (`sourceBlocks.ts` `legacyHeadingLevel`); under a NOTE title → default level.
- `relevel(text, level, {defaultLevel})` → `{text, marked}`: ¶ drops `#`s and the mark; a text with `#`s keeps the `#` form (Q2); one without gets the mark for the default level and `#`s for any other.
- `fileHeadingText(text, level)`: a heading without `#`s gets its level's `#`s in a linked file (R5).

Callers: `outlineModel.buildOutline` (`OutlineOptions` = `HeadingContext`), `outlinePlan.plannedOrder` (takes the context; `useOutline` exposes `headingContext`, also used by `LevelChoice` and `OutlineTab`), `outlineApply.levelEdits` (`LevelEdit.marked`, written by `withLevel` into the tag), `planTitles` (`defaultLevel` from `titleSync`), `sourceExport.serialize` (edited, added and moved text; `CrossingOptions.defaultLevel`, `SourceItem.underTitle`), `textboxScan` (`headingLevel`, `role`).

## 3. The mark in the block tag (`domain/blockTag.ts`)

- `d?: 1` on a textbox's tag: a heading at the default level without `#`s. Any other value is dropped when parsed.
- `withHeadingMark(userData, marked, now)`: sets or clears it; a textbox without a tag of ours gets one only to be marked.
- `pieceTag` moved here from `cleanupApply.ts`: tail pieces of a cut block don't carry `d` (only a block's first piece can be a heading).
- Pen-edit splits insert new paragraphs without `userData`. A join keeps the first textbox's tag: a heading joined with the paragraph below stays a heading, as with `#`s (accepted).

## 4. Taking over (R1, R6)

- `noteTitlesPlan.ts` `planTakeover(elements, now)`: the titles not ours that cover a normal textbox (`covers`), and each covered textbox's new `userData` (marked, unless its `#`s decide). Titles over handwriting or over nothing are not listed. `takeoverNote(count)` is the one line the check and the result show.
- `actions/titleSync.ts` `takeOverTitles(read, now)`: runs the plan on every page an apply has read and puts the new `userData` into those elements, so every write that follows (moved, restyled, cut into pieces, reinserted on another page) carries the mark; returns per page the titles to delete and the marked elements, plus the titles for the backup. `unwrittenMarked` gives the marked textboxes the caller doesn't write anyway.
- `applyOutlinePlan` and `applyCleanup` call it right after reading the pages, add the titles to the page's deletions and the unwritten marked textboxes to its modifications; the existing `syncTitles` then puts our titles on.
- Pages: every page the action rewrites (Outline: rebuilt and level-only pages; Clean up: its range and the pages losing blocks). A level change of a heading under a user's title puts its page there already, so ¶ works by the same path.
- Checks: the blocker "a heading made with NOTE's title can't be moved yet" is gone from both; Clean up's "the file shares its first page…" is `kind: 'plan'` now. `checkRebuild` reads the level-only pages too, to count the takeover.
- Backup: `OutlineBackupPayload.titles` (`{page, rect, style}`) for the titles taken over.

## 5. Decisions (Tilman, 2026-12-08)

- Q1 DOCX: consistent with the Outline. Headings only by the heading rule, with the default level; the "Heading" style rule and "Textboxes in Supernote title areas are headings" are gone; paragraph and comment rules reach up to 200; stored rules with a heading rule are widened to its max on read (`settingsModel.ts` `withoutHeadingRule`). The unused editable-config helpers in `exportConfig.ts` went with it.
- Q2: a heading with `#`s keeps the `#` form at any level; only textboxes without `#`s use the mark.
- Q3: `covers` (half of the smaller overlaps) for the scan too; titles are always read by the scan.
- Q4: Restore titles doesn't take over.
- Q5: the takeover is per page, also on a page shared with another file in a one-file Clean up.

## 6. Tests

- `__tests__/domain/headingRule.test.ts`: the rule table, `relevel` for each case, `fileHeadingText`.
- `manuscriptOutline.test.ts` (block tag): `d` parsed, `withHeadingMark`, `pieceTag`.
- `linkedFiles.test.ts` (file titles): a marked heading titled at the default level; `planTakeover`; `takeoverNote`.
- `sourceLink.test.ts`: a marked heading and an untagged one under a title written with their `#`s.
- `settingsModel.test.ts`: old rules widened; the export UI and classification tests follow the three classes.

## 7. Device test

1. A note with 3 headings made with NOTE's title tool (one with `## ` typed in it), paragraphs between, on 2 pages.
2. Outline: move a paragraph across a heading → the planned line says "3 NOTE titles taken over as headings" → Apply → done; the table of contents shows the 3 headings with Manuscript's title style, texts unchanged (no `#`s added).
3. A taken-over heading → Level ¶ → Apply → no title, a paragraph; again → `#` (default) → title back, no `#` in the text.
4. A heading made with NOTE's title, not yet taken over → Level ¶ → Apply → a paragraph (was: stayed a heading).
5. Settings → Layout → Clean up on a note with NOTE titles → runs, headings in their level's style.
6. Linked note: a taken-over heading without `#`s → Update → in the .md it starts with the default level's `#`s.
7. Export DOCX: a heading under a NOTE title is Heading 1 at default level 1; large text without title or `#` is a paragraph.
8. A NOTE title over handwriting on a cleaned-up page stays.

## As built

- S1 (heading rule) and S2 (takeover) are one commit: the mark is only reachable through the takeover and the level changes, and both touch the same apply loops, so a split would have left an intermediate state with the mark written but never taken over.
- The pure takeover plan is in the domain (`planTakeover`) rather than only in the action helper: it is tested there, and both checks count with it.
- `textboxScan` reads the default level from the settings itself (all three callers would pass the same value).
