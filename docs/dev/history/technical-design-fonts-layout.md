# Technical design: text font, Andika, paragraph spacing (agreed, 2026-11-24)

Ideas and decisions: claude.ai project document `claude/ideas-fonts-typography.md` (F1).

**Code read:** `main` at `a4a1bc4` (merge of `feature/linked-files`: Settings tabs, Clean up, Housekeeping, aside area). Since then the plugin was renamed to Manuscript: the copy folder for Ratta's fonts is `MyStyle/Manuscript/fonts` (`PLUGIN_FONT_DIR`), and Getting started exists (§3.6).

**Branch:** `feature/fonts-layout`, from the device spike S0 (§6, `spike/fonts-s0`); S1–S3 are built together. Same rules as always: reuse what is there, one source of truth, delete what goes, files ≤ 1,000 lines, each step with tests, docs and deletions in the same commit.

## 1. Requirements as decided (Tilman, 2026-11-23/24)

1. **One font for text**, chosen on Settings → Layout, part of the styles: used by the import, Clean up layout and the Outline's level changes for paragraphs, headings and file titles. Sizes and bold stay per style.
2. **The list** shows: Andika (recommended), the user's fonts in `MyStyle/fonts`, the system font, and those of Ratta's built-in fonts the plugin knows of (3). A font the plugin **can't measure** is shown greyed, with a short explanation why and how to make it usable, and can't be chosen (forbid, not warn). Showing them is on purpose: users see they exist and why they aren't offered.
3. Ratta's fonts can be seen but not opened, and their folder can't be listed (S0). The plugin knows a built-in font **(a)** from a copy in its copy folder (`MyStyle/Manuscript/fonts`) — then it is measurable and can be chosen — and **(b)** from a textbox in the open note that uses it — then it is listed greyed, with the hint to put a copy in the copy folder. No list of Ratta's fonts is kept in the code (Tilman, 2026-12-03). The copy folder stays, for this case only.
4. **Andika ships with the plugin, unchanged** (Andika Regular, SIL OFL). Nothing is written before the user taps **Install Andika**; it is copied to `MyStyle/fonts` **and chosen** as the text font (who installs it wants to use it).
5. **Space between paragraphs** (default 18) and **space before headings** (default **48**): two numbers on the Layout tab.
6. **A heading never ends a page alone:** if the block after it doesn't fit below it, the heading goes to the next page too — in the import, Clean up and the Outline's Apply.
7. **One layout core:** the import, Clean up and the Outline's Apply place blocks with the same code (§3.1) and take styles from the same place (§3.2); they differ only in what they feed in.
8. Kept out (later): text size scaling, info line, Andika as reset default, extra-wide variants, font by block status, typography settings.

## 2. What is there

- **Fonts.** A textbox names its font by a path (`textBox.fontPath`): the system font `/system/fonts/DroidSansFallbackFull.ttf` (`NOTE_SYSTEM_FONT_PATH`), user fonts `/storage/emulated/0/MyStyle/fonts/<name>`, Ratta's fonts `/storage/emulated/0/.data/fonts/<name>` (unreadable for plugins; host facts §4). `TextboxMetricsModule.kt` loads the path, then `MyStyle/fonts/<name>`, then `MyStyle/Manuscript/fonts/<name>` (`domain/fontPaths.ts` `buildFontFallbackPaths`); `typefaceStatus` starting with `default` = no readable copy (`isDefaultTypefaceStatus`).
- **The import** gives every new textbox `NOTE_SYSTEM_FONT_PATH` (`actions/textImport.ts` ×3) and measures in it. **Clean up** keeps each textbox's own font (`cleanupApply.ts` `fonts` map, `styled()` sets size and bold only). The Outline's level changes set size and bold, keep the font.
- **Styles:** `TextboxImportSettings.structure.{paragraph, heading1–3}: {fontSize, bold}` — no font. "The style of a level" is looked up **three times**: `importParsing.ts` `getHeadingStyle`, `outlineApply.ts` `levelStyle`, `cleanupApply.ts` `styleOf`.
- **Page layout:** `domain/pageLayout.ts` `PageLayout {margins, breakBefore, blockGap}`; `blockGap` (default 18) is parsed (`settingsModel.ts` `parseLayout`) but not on the screen.
- **Placing blocks down pages** exists **four times**, each with the same rule at its heart (a block goes to the next page when it starts a page or `y + gap + height > bottom`; no gap at a page's top):
  - `blockPagination.ts` `paginateTextboxBlocksIntoPages` — import (measures, cuts tall blocks, `blockGap`, `breakBefore`);
  - `cleanupLayout.ts` `layoutCleanup` — Clean up (boxes `{id, height, startsPage}`, one gap);
  - `outlineLayout.ts` `layoutRebuild` — Outline's Apply (each block keeps its own gap from the page, `gapsAbove`; starts at the first change; pages after the last change stay as they are; stops early when the rest is unchanged);
  - `outlineLayout.ts` `layoutAside` — the aside area (fixed gap `MIN_GAP * 3`).
- **Layout tab:** `screens/manuscript/settings/LayoutSettings.tsx` (145 lines), two columns: *Page* (margins, New page before, Clean up section) and *Text* (sizes, Bold headings, Reset to defaults). Parts: `SettingsParts.tsx` (`Section`, `Hint`, `Row`), `ui/NumberField`, `ui/Checkbox`, `ui/PillButton`, `ui/PagedSection`.
- **Files:** directory listing `storage/folderFiles.ts` (`RNFS.readDir`, `.txt`); writing outside the plugin folder `storage/sourceFile.ts` `writeTextFile` (host copy `FileUtils.copyFile` first, direct write second, read back). No binary asset is bundled today (help pictures are strokes).

## 3. Design

### 3.1 One layout core — `domain/blockStacking.ts` (new, pure)

The rule "where does the next block go" lives in one place. All four placers use it; what differs between them is only what they feed in (which gaps, where they start, when they may stop).

```ts
export type StackCursor = {page: number; y: number; firstOnPage: boolean};
export type StackItem = {
  height: number;
  /** Space above it when it isn't first on its page. */
  gap: number;
  /** A linked file's divider, a heading of a level set to break. */
  startsPage: boolean;
  /** A heading: what must fit below it too (the run of headings after it + the first block after
   *  the run, with their gaps); 0 for other blocks. */
  keepWithNext: number;
};
/** Where `item` goes from `cursor`: same page, or the top of the next one. */
export function placeNext(cursor: StackCursor, item: StackItem, frame: PageFrame):
  {top: number; page: number; next: StackCursor};
/** What a heading at `index` needs below it (0 when the block isn't a heading). */
export function keepWithNextHeight(items: Array<{height: number; gap: number; heading: boolean}>, index: number): number;
/** The whole stack from `firstPage` (import, Clean up, aside area). */
export function stackBoxes(boxes: StackBox[], frame: PageFrame & {left: number; right: number}, firstPage: number):
  {placements: Map<string, Placement>; pageCount: number};
```

- **The rule** (`placeNext`): new page when the item starts a page, or `y + gap + height > bottom`, or `y + gap + height + keepWithNext > bottom` — never when it is first on its page (so nothing loops, and a heading with a run too tall for any page is placed as it comes).
- **Keep with next:** a heading's `keepWithNext` is the run of headings directly after it (`#` then `##`) plus the first block after the run, with their gaps. A heading that would end its page alone therefore starts the next one.
- **Gaps:** `PageLayout` gains `headingGap: number` (default **48**; `blockGap` stays 18). Import and Clean up give a heading `headingGap`, any other block `blockGap`.

**Who feeds in what:**

| | Blocks | Gaps | Starts at | Stops |
|---|---|---|---|---|
| **Import** (`blockPagination.ts`) | measured, tall ones cut (`splitIntoPageFittingPieces`) | layout: `blockGap` / `headingGap` | first new page | end |
| **Clean up** (`cleanupApply.ts`) | measured in their style, cut or joined (`fitText`) | layout: `blockGap` / `headingGap` | the scope's first page | end of scope |
| **Outline's Apply** (`layoutRebuild`) | as they are on the page (grown headings measured) | **each block's own gap** (`gapsAbove`, unchanged) | page of the first change | later pages unchanged / rest unchanged |
| **Aside area** (`layoutAside`) | as they are | fixed `MIN_GAP * 3` | after the text | end |

- **Import:** `paginateTextboxBlocksIntoPages` keeps its signature (plus `headingGap`, `isHeading?: (block) => boolean`): measure every block and cut the tall ones as today → boxes (pieces of one block: only the first can start a page or be a heading) → `stackBoxes` → the same `TextboxBlockPage[]` as today. Its own loop goes.
- **Clean up:** `layoutCleanup` is replaced by `stackBoxes` (moves out of `cleanupLayout.ts`); boxes get `heading: head.kind !== 'paragraph'`.
- **Outline's Apply:** `layoutRebuild`'s loop keeps its own parts (where to start, untouched later pages, early stop) and calls `placeNext` for the step. `LayoutBlock` gains `heading?: boolean` (`outlineApply.ts` already knows each block's planned level where it sets `startsPage`); `keepWithNextHeight` over the blocks in their new order with their own gaps. **The Outline keeps each block's own gap** on purpose: Apply moves blocks, it doesn't re-space them; Clean up is what applies the layout's spacing.
- **Aside area:** `layoutAside` calls `stackBoxes` with its fixed gap and no headings.

So the three ways of laying out text are the same code with different inputs. What stays different is real: the import and Clean up measure text and cut long blocks; the Outline moves blocks that already exist and leaves untouched pages alone.

### 3.2 One source for styles — and the text font

- `TextboxImportStructureSettings` gains **`fontPath: string`** (default `NOTE_SYSTEM_FONT_PATH`): the text font, one for all levels. Parsed in `parseImport`: a string starting with `/`, else the default. `withDefaultStyles` resets it to the system font (Andika isn't the reset default).
- **`styleForLevel(structure, level): {fontSize, bold, fontPath}`** in `importSettings.ts` (pure): `#`–`###` their heading style, 0 the paragraph style, the text font for all. It replaces `getHeadingStyle` (import parsing), `levelStyle` (Outline) and `styleOf` (Clean up; a file's divider = level 1, a placeholder keeps its own style as today).
- **Import:** the three `NOTE_SYSTEM_FONT_PATH` in `textImport.ts` become the text font (paragraph boxes and continuous text); blocks measure with it.
- **Clean up:** `styled()` sets size, bold and font from `styleForLevel`; `fitText` measures with the text font. A protected block's placeholder keeps its own font and size.
- **Outline's level changes:** set size, bold **and font** — the whole style of the new level, from the same function. (A block whose level doesn't change keeps its font until Clean up.)
- **Unchanged on purpose:** textboxes the review creates (they take their neighbour's style), pen-edit number boxes (system font, `penEditElements.ts`).

### 3.3 The font list — `domain/fontChoices.ts` (new, pure) + `actions/fontChoices.ts`

```ts
export type FontSource = 'recommended' | 'user' | 'system' | 'device';   // device = Ratta's
export type FontChoice = {
  path: string;            // what textboxes get: the path NOTE draws with
  name: string;            // "Andika", "Lato Regular", "System font"
  source: FontSource;
  installed: boolean;      // false only for Andika before Install
  hasCopy: boolean;        // a Ratta font with a copy in the copy folder
  measurable: boolean | null;   // null = not checked yet
};
export function fontChoices(input: {
  userFiles: string[];          // names in MyStyle/fonts
  copyFiles: string[];          // names in MyStyle/Manuscript/fonts
  noteFonts: string[];          // font paths of the open note's textboxes
  chosen: string;               // the setting, so a chosen font missing from the folders still shows
}): FontChoice[];
export function fontDisplayName(fileName: string): string;   // "Lato-Regular.ttf" → "Lato Regular"
export function fontCaption(choice: FontChoice): string;     // §3.5
export function chosenFontWarning(choices: FontChoice[], chosen: string): string | null;
```

- **Order:** Andika (installed or not; never twice — `Andika-Regular.ttf` in `MyStyle/fonts` is this row), the user's fonts (A–Z), System font, Ratta's fonts (A–Z; those with a copy first). Font files: `.ttf`, `.otf` (case-insensitive).
- **Paths:** Andika `USER_FONT_DIR/Andika-Regular.ttf`; user fonts `USER_FONT_DIR/<name>`; system `NOTE_SYSTEM_FONT_PATH`; Ratta's fonts `DEVICE_FONT_DIR/<name>` (new constant `/storage/emulated/0/.data/fonts`), known from `copyFiles` (a) and from `noteFonts` paths in `DEVICE_FONT_DIR` (b). A note font in `MyStyle/fonts` or the system font is already in the list; any other note font path (a folder the plugin doesn't know) is listed by its file name like a Ratta font.
- **Note fonts** come from the Outline's scan of the open note (`ScannedTextBox.fontPath`, cached, `manuscriptCache.ts`), else from the current page, read when the Font section opens. The `.data/fonts` folder isn't listed: plugins may not (host facts §4).
- **Measurable:** `actions/fontChoices.ts` checks each choice once with the existing native measurement (`probeFontFile(path, buildFontFallbackPaths(path))` in `textboxMetrics.ts` → `!isDefaultTypefaceStatus(typefaceStatus)`; fallbacks included, so a Ratta font with a copy counts). Cached for the session by path + file size + modification time (a newly copied file is checked again). Andika before Install: not checked — the row shows Install instead.
- **Listing:** `storage/fontFiles.ts` `listFontFiles(dir)` (from S0; a failed listing is logged and counts as empty).
- **Warning** (`chosenFontWarning`): the chosen font isn't measurable or is gone → one line under the list: "Text uses 851tegakizatsu, which can't be measured: marks on it would be ignored. Choose another font, or put a copy of its file in MyStyle/Manuscript/fonts."

### 3.4 Andika: bundled, installed on request

- **In the repo:** `assets/fonts/Andika-Regular.ttf` (Andika 7.000 from SIL's release, unchanged, 803 KB; its name table already carries the copyright and the OFL notice) and `assets/fonts/OFL.txt`. README gets a "Fonts" note (credit to SIL, license); the `.snplg` carries `OFL.txt` (the OFL's condition for redistribution).
- **How the plugin finds the file on the device** — decided by the spike S0:
  - *A (preferred):* a Metro asset: `require('../../assets/fonts/Andika-Regular.ttf')` (`ttf` is a default Metro asset type); the build's `--assets-dest` puts it into the package (`raw/assets_fonts_andikaregular.ttf` next to the bundle); at runtime `Image.resolveAssetSource(asset).uri` gives a `file://…` path next to the bundle. `OFL.txt` the same way (`txt` added to `assetExts` in `metro.config.js`).
  - *B (fallback, not needed — S0 found A works):* the font as a base64 string in the bundle.
- **Install** (`actions/fontChoices.ts` → `storage/fontFiles.ts` `copyFontFile`): the asset's path → `FileUtils.copyFile(source, USER_FONT_DIR/Andika-Regular.ttf)`, else a direct `RNFS.copyFile` — the order of `writeTextFile`, for a binary file — → done only when the target's size equals the source's.
  - Same name, same size already there → nothing written, counts as installed.
  - Same name, different size → not overwritten: "A different Andika-Regular.ttf is already in MyStyle/fonts — left as it is." (The row then offers that file as a user font.)
- **After installing, Andika is chosen** as the text font. Status: "Andika installed and chosen for text. Existing pages change with Clean up layout."
- **Policy:** a new place the plugin writes. `DEVELOPMENT-POLICY.md` §3 (allowed: `MyStyle/fonts/Andika-Regular.ttf`, only on Install), `AGENTS.md` P0 path rule, README, `supernote-host-facts.md` (whatever S0 finds).

### 3.5 The Layout tab

*Page* column (left):

```
Page
Margins   Left [100]  Top [100]  Right [280]  Bottom [625]
Space     Between paragraphs [18]   Before headings [48]
New page before  ☐ #  ☐ ##  ☐ ###
Every linked file starts on a new page. A heading always stays with the text after it.
Clean up layout …                                  (as today)
```

*Text* column (right) — a **Font** section on top, then today's *Text* section:

```
Font for text                                                ‹ 1/2 ›
✓ Andika                recommended · more room for marks
  Lato Regular          your font
  System font
  851tegakizatsu        built in · measured from your copy
  Kyokasho              built in, used in this note · can't be used: the
                        plugin can't read built-in fonts. Put a copy of its
                        file in MyStyle/Manuscript/fonts to use it.
  Fancy Script          your font · can't be used: the plugin couldn't read this file.
Text uses Fancy Script, which can't be measured: …     (only when it applies)

Text   Paragraph [36]  # [52]  ## [46]  ### [40]   ☑ Bold headings
Used by the next import, the Outline's level changes and Clean up layout.
[Reset to defaults]
```

- The list is a `ui/PagedSection` (self-measuring, no scrolling); a row is one tap target: name and caption (`fontCaption`). The chosen row bold with ✓ (new `GLYPH.chosen`).
- **Fonts that can't be used:** name and caption in the secondary text colour; tapping does nothing. The **caption says why and what helps**, so the meaning never rests on grey alone (DEVELOPMENT-POLICY §4):
  - built-in, no copy (known from the note): "built in, used in this note · can't be used: the plugin can't read built-in fonts. Put a copy of its file in MyStyle/Manuscript/fonts to use it."
  - a file that fails to load: "your font · can't be used: the plugin couldn't read this file."
  - Row height comes from the caption's length (`PagedSection`'s `rowHeight`), so the long explanation fits.
- Andika not installed: caption "recommended · more room for marks" and a small **Install** `PillButton` in the row.
- Status of Install and of a failed listing in the screen's status line, as other settings do.
- Hook `screens/manuscript/settings/useFontChoices.ts`: loads the lists on mount, checks measurability row by row (caption "checking…" until done); `choose(path)` and `install()` update settings through `updateSettings`, as `LayoutSettings` does.
- `FontSection.tsx` is its own component; `LayoutSettings.tsx` stays small.

### 3.6 Getting started

One line "For more room between lines, choose the font Andika in Settings → Layout" — no own flow.

## 4. Files

| File | Change |
|---|---|
| `src/domain/blockStacking.ts` | new: `placeNext`, `keepWithNextHeight`, `stackBoxes` |
| `src/domain/cleanupLayout.ts` | `layoutCleanup` removed (→ `stackBoxes`) |
| `src/domain/blockPagination.ts` | its loop replaced by boxes + `stackBoxes` |
| `src/domain/outlineLayout.ts` | `layoutRebuild` steps with `placeNext`; `LayoutBlock.heading`; `layoutAside` → `stackBoxes` |
| `src/domain/pageLayout.ts` | `headingGap` (default 48) |
| `src/domain/importSettings.ts` | `structure.fontPath`, `styleForLevel`, `withDefaultStyles`, `withTextFont` |
| `src/domain/importParsing.ts` | `getHeadingStyle` → `styleForLevel` |
| `src/domain/settingsModel.ts` | parse `headingGap`, `structure.fontPath` |
| `src/domain/fontPaths.ts` | `DEVICE_FONT_DIR`, `ANDIKA_FILE`, `isFontFileName` |
| `src/domain/fontChoices.ts` | new, pure (§3.3) |
| `src/storage/fontFiles.ts` | from S0: `listFontFiles`, `copyFontFile` (Install) |
| `src/supernote/bundledAsset.ts` | from S0: the bundled file's path (route A) |
| `src/domain/exportClassification.ts`, `actions/textboxScan.ts` | `ScannedTextBox.fontPath` |
| `src/actions/fontChoices.ts` | new: lists + measurability check with cache |
| `src/supernote/textboxMetrics.ts` | `probeFontFile` (from S0) |
| `src/actions/textImport.ts` | text font, `headingGap`, heading flag |
| `src/actions/cleanupApply.ts` | `styleForLevel` (font included), `stackBoxes`; `styleOf` goes |
| `src/actions/outlineApply.ts` | `styleForLevel` (font included); `heading` on layout blocks; `levelStyle` goes |
| `src/screens/manuscript/settings/LayoutSettings.tsx` | spacing fields, Font section, hint texts |
| `src/screens/manuscript/settings/FontSection.tsx`, `useFontChoices.ts` | new |
| `src/ui/glyphs.ts` | `chosen: '✓'` |
| `assets/fonts/Andika-Regular.ttf`, `OFL.txt`; `metro.config.js` (A) | new |
| Docs | README (Main Features, Fonts, write place), CHANGELOG, `DEVELOPMENT-POLICY.md` §3, `AGENTS.md`, `design-overview.md` (one layout core, one style source, font choice), `supernote-host-facts.md` |

## 5. Tests (Jest)

- `blockStacking.test.ts` (with `layoutCleanup`'s cases from `cleanupLayout.test.ts`, moved): `placeNext` — fits, doesn't fit, starts a page, no gap at a page top, never a new page when first on it; `keepWithNextHeight` — a heading, a `#`+`##` run, a paragraph (0), at the end; `stackBoxes` — heading gap vs block gap, a heading at a page bottom moves with its paragraph, a run taller than a page is placed as it comes.
- `pagination.test.ts`, `sourceLink.test.ts`: unchanged results with `headingGap` = `blockGap` (proves the import's refactor); new: a heading at the page bottom.
- `outlinePlan.test.ts`, `asideArea.test.ts`: unchanged results (proves the Outline's and the aside area's refactor); new: an Outline move that leaves a heading at a page bottom → it goes with its block.
- `settingsModel.test.ts`: `headingGap`, `structure.fontPath` defaults and parse (bad values → defaults).
- `importSettings.test.ts`: `styleForLevel` for 0–3 (and > 3) with the font; `withDefaultStyles` resets the font; `withTextFont`. `importParsing.test.ts` unchanged.
- `fontChoices.test.ts`: order, Andika once (installed / not), a copy names a Ratta font, a note font in `.data/fonts` without a copy listed (not usable), note fonts already listed not twice, `.otf`/case, display names, captions for each case, a chosen font missing from all folders still listed (not measurable), warning text.

## 6. Steps

- **S0 — device spike (before building):** (1) route A: does `Image.resolveAssetSource` give a readable `file://` path for a bundled `.ttf`? Else B. (2) `FileUtils.copyFile` / `RNFS.copyFile` into `MyStyle/fonts` works, size matches. (3) Does NOTE's font picker show the copied font right away, or after reopening the note? Does a textbox with `fontPath` `MyStyle/fonts/Andika-Regular.ttf` draw in Andika? (4) Can `.data/fonts` be listed with `RNFS.readDir`? (5) Bold headings in Andika: NOTE's bold flag good enough? Results → host facts.
  - Runs as **Settings → Diagnostics → Font experiments (temporary)** on `spike/fonts-s0`: *Font experiments* checks (1) and (4), the line height of Andika next to the system font, every font folder's files (loads or not, how long a check takes) and the font path, size and bold of the current page's textboxes, and saves it all to EXPORT; *Install Andika (test)* is the copy of §3.4 (2), without choosing the font. (3) and (5) are looked at by hand in NOTE. The section is removed before the next release (`RELEASING.md` §5).
  - **Found (A5 X, 2026-12-03):** (1) **route A works**: the asset lies at `<pluginDir>/raw/assets_fonts_andikaregular.ttf`, complete (802,572 bytes), and loads; B is dropped. (2) The copy into `MyStyle/fonts` works, sizes match, a second Install writes nothing. (3) NOTE's font picker offers Andika at once; a textbox set to it carries `/storage/emulated/0/MyStyle/fonts/Andika-Regular.ttf` — the path §3.3 gives Andika. (4) **`.data/fonts` can't be listed** ("outside whitelist"), nor `/system/fonts`; Ratta's fonts are only known from copies in `MyStyle/Manuscript/fonts` and from textboxes that use them — §3.3 changes accordingly. (5) NOTE's bold is good enough for headings in Andika. Andika's line is 62.3 px at size 36 against the system font's 48 (×1.3). Loading a font sometimes takes over 1 s (host facts §4), so the list checks row by row as §3.5 plans.
- **S1 — one layout core and spacing:** `blockStacking.ts`; import, Clean up, Outline's Apply and aside area on it (results unchanged, tests prove it); then `headingGap`, keep with next, the two fields. Device: import a file with headings near page ends; Clean up; an Outline move that pushes a heading to a page end; set aside.
- **S2 — one style source and the text font:** `styleForLevel` replaces the three lookups; the setting; import, Clean up and level changes use it; Font section with the list and measurability (no Andika yet). Device: choose a user font, import, change a level, Clean up; a Ratta font with and without copy.
- **S3 — Andika:** bundle, Install (chooses it), policy/README/host facts, CHANGELOG. Device: install on a device without it, once more (nothing written), with a different file of that name; import and mark in Andika.

Each step: `npm run check`, a commit with a "Device test:" block.

## 7. As built

Built on `feature/fonts-layout` (S1–S3 together, after S0 on `spike/fonts-s0`).

- **Stacking:** `blockStacking.ts` as designed. `stackBoxes` returns each box's page and top only; callers add left and right (`layoutCleanup` stays as a small wrapper giving full width, `layoutAside` keeps each block's own edges). `PageFrame` and `Placement` moved there (`outlineLayout.ts` re-exports them). Keep with next only applies when the heading and what it keeps fit together on an empty page; otherwise the heading would end the next page alone just the same.
- **Outline:** a block is a heading for keep with next when its planned kind is a heading or a file divider. When a heading moves on to its page and the rest is as before, the rebuild stops there as always.
- **Styles:** `styleForLevel` also feeds the import's paragraph and divider styles; the Outline's level changes measure in the text font, so they no longer read their pages for fonts.
- **Font list:** note fonts come from `ScannedTextBox.fontPath` (the Outline's cached scan), else the current page. A copy in `MyStyle/Manuscript/fonts` named like one of the user's fonts (an older Andika, say) isn't taken for a built-in font. A chosen Andika that isn't installed gets its own warning line. Measurability is remembered by path and the listed file's size and date.
- **Install:** `actions/fontChoices.ts` `installAndika` with `storage/fontFiles.ts` `copyFontFile` and `supernote/bundledAsset.ts` from S0. It copies only through the host's `FileUtils.copyFile`, without the direct `RNFS.copyFile` of §3.4: the InkHub review settled on one write method outside the plugin folder. The Font experiments tool was removed again.
