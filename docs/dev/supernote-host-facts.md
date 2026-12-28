# Supernote host facts

> **About this document.** How the Supernote and its plugin host behave where Ratta's SDK
> documentation (`sn-plugin-lib`, docs.supernote.com) says nothing, says it unclearly, or says
> something else - facts found on the device or by tracing a bug. Each entry says what the host
> does and where Manuscript deals with it. Present tense; when a firmware or library update
> changes a fact, update the entry.

Library: `sn-plugin-lib` 0.2.3.

## 1. Files and folders

- **Paths use `/` only.** The device runs Android: a backslash is an ordinary character in a file
  name, not a folder separator. A path like `<pluginDir>\backups\file.json` names a file or
  folder *next to* the plugin folder, not inside it.
- **A plugin may write only inside its own private folder** under
  `/data/user/0/com.ratta.supernote.pluginhost/files/plugins/<pluginID>/`. A write anywhere else
  in `plugins/` fails with "Plugin [<pluginID>] is not allowed to access other plugin's private
  dir: <path>" - this includes a `\`-joined path that only looks like it is inside.
  In Manuscript: `src/domain/backupPaths.ts` builds the backup paths, tested in
  `__tests__/domain/backupPaths.test.ts`.
- `PluginManager.getPluginDirPath()` is typed `string | null | undefined`; a missing value stops
  the action before anything is written.
- **Settings** live in the plugin folder too: `<pluginDir>/settings.json`
  (`storage/settingsFile.ts`). A missing plugin folder means the settings stay in memory for the
  session.
- **The file selector** `RattaFileSelector.selectFile` (sn-plugin-lib) opens the Supernote's own
  file selector: `suffixList` limits the file types, `needSelectFolder` + `limitPath` open it in
  a folder and keep the user there. It answers with an array of absolute paths, or null/empty
  when cancelled. `limitPath` is optional. Import uses it for `.txt` files from any folder,
  opening in the current note's folder (`supernote/fileSelector.ts`); the returned path is checked
  again (`chosenTextFilePath`). Opening in INBOX, `.txt` only, is confirmed on the device; which
  folders it offers without `limitPath` is not.
- **Linked files** keep their record in `<pluginDir>/sources/`. A plugin with FILE:WRITE may write
  a linked file back where it is, in the shared folders (Note, INBOX, Document; device A5 X).
  `storage/sourceFile.ts` writes through the host: a temporary file in the plugin's storage,
  `FileUtils.copyFile` to the target, then a read-back check. Confirmed on the device for INBOX
  (the copy wrote the file, no direct write was needed); EXPORT works the same way.

## 2. Permissions

- FILE:READ and FILE:WRITE are runtime permissions: they are declared in `PluginConfig.json`
  (`uses-permissions`) and asked for with `PluginManager.requestPermission` before the first file
  or note call (`src/supernote/permissions.ts`). Without them, note and file calls fail with host error
  codes 1500, 1501 or 1503.
- **Permission answers:** `hasPermission` answers 1 (granted) or 0; `requestPermission` answers
  1 ("Allow this time only"), 2 ("Always allow"), 0 ("Don't allow") or -1 when the dialog is
  closed without a choice. Only 1 and 2 are grants (`domain/permissionResult.ts`); counting -1 as
  one lets the plugin start and the host then refuses the first file call.
- **INTERNET** is a runtime permission too, declared in `PluginConfig.json` and asked with the same
  calls. Manuscript asks it only right before Import from URL's first download of a session, with
  `hasPermission` bounded by 8 s and the dialog by 120 s, as Kept GTD does
  (`ensureInternetPermission`). Plain HTTP to a phone on the local network works from inside the
  plugin host (another plugin, NoteDraft, fetches from one).

## 3. Notes and elements

- **Headings are title elements** (type 100) that cover a textbox. Their style and the covered
  element live on `element.title` (`style`, `controlTrailNums`, plus `X`, `Y`, `width`, `height`,
  `page`), not on the element itself. Title style 0 removes a heading; 1-4 are the heading
  styles.
- **Plugins can write titles** the way Kept GTD does: an element of type 100 from
  `createElement`, its `title` set to the covered textbox's rectangle, its number in
  `controlTrailNums` and a style, inserted with `PluginFileAPI.insertElements`
  (`supernote/noteTitles.ts`). The titles over linked files' names carry the plugin's tag in
  `userData`. `controlTrailNums` from `getTitles` don't always name the page's element numbers, so
  the plugin matches a title to its textbox by their rectangles. A title's place is its own `X`, `Y`,
  `width` and `height`; its `recognizeResult` is not its place (concluded from issue #122, an empty page that
  looked full; not measured). Whether NOTE keeps a title's
  `userData` through saves and edits is checked on the device.
- **Links to a page of the same note** are written like titles: an element of type 600 from
  `createElement`, its `link` with category 0 (text), style 0 (underline), link type 0 (a page of a note), the
  note's path, the page counted from 0, its rectangle and text (`supernote/noteLinkElements.ts`).
  `PluginNoteAPI.insertTextLink` can't carry `userData` and needs the page open. Whether NOTE keeps a
  link's `userData` and text through saves, and corrects its page when pages are inserted before it, is checked on the
  device.
- **A textbox under a title is locked on the page** (reported from the device): its text can't be edited
  until the title is removed, and pen marks on it are no use there. The plugin can still change it
  through the file API.
- **Pictures:** `PluginNoteAPI.insertImage(path)` puts a PNG (or JPG) into the open page; the
  host checks that the file exists, and where the picture lands is its choice (the middle of the page)
  (`supernote/noteImage.ts`, the cheat sheet). The file is written to the plugin's own folder
  first. A picture is an element of type 200; marks are only strokes and straight lines, so a
  picture is never read as one. It works with the plugin view open; the picture lands in the
  middle of the page and the user moves, resizes and erases it like any picture (device, A5 X).
  If inserting fails, the cheat sheet goes to EXPORT instead.
- **Files bundled with the plugin** (Metro assets such as `assets/fonts/Andika-Regular.ttf`)
  lie in `raw/` next to the bundle in the plugin folder
  (`<pluginDir>/raw/assets_fonts_andikaregular.ttf`; the bundle is `<pluginDir>/textboxhelper.bundle`).
  `Image.resolveAssetSource` answers that as a `file://` address; the file is complete, loads as
  a font, and `FileUtils.copyFile` copies it into `MyStyle/fonts` (`supernote/bundledAsset.ts`,
  `storage/fontFiles.ts`).
- **Folder listing:** a bound folder is listed with `RNFS.readDir` (`storage/folderFiles.ts`);
  whether that works in every folder the file selector offers (Document, the sync folder) is
  checked on the device.

- **Element uuids are not identities.** The same untouched textbox comes back with a different
  `uuid` from one read to the next, and the lasso's elements have other uuids than the page's.
  They are handles of the SDK's element cache (`recycleElement`). What stays with an element is
  its `userData`: pen edits write it onto their badges and numbers and onto the user's tagged
  strokes, and find them by it.
- **`userData` travels with copies.** Lasso copy and paste, on the same page or onto another page,
  keeps every copied element's `userData` (tagged strokes, mark strokes, badges, number
  textboxes; device, A5 X): a copied tag carries the same entry id as its original.
- **Page numbers are not identities.** Pages are addressed by their 0-based index, which changes
  when the user inserts, deletes or moves a page; the SDK has no page id, no page insert/delete
  event and no page copy or move API. The pen-edit index therefore stores a page only as a hint
  and goes by the badges (`domain/penEditSync.ts`).
- **Layers belong to one page** (device, A5 X, Layer experiments): a new page has only the main
  layer (0) and the background (-1); at most three custom layers (1–3), a used id is refused
  ("Layer already exists"). `insertLayer` sets name and visibility in one call, leaves the user's
  current layer current and changes no element number (about 90 ms); `getLayers` takes about
  30–40 ms per page; `deleteLayers` about 320 ms. A hidden layer shows in NOTE's layer panel as
  hidden. Copying or moving a page takes its layers along; names up to 40 characters (with `-`)
  work; empty layers survive a save and reopening.
- **`modifyLayers` is not to be trusted by its answer:** a rename + show took effect, yet the call
  reported failure. Read the layers back instead.
- **`layerNum` on an inserted element is ignored:** an element inserted with a custom layer's
  number lands on the main layer.
- **Plugin writes are not in NOTE's undo history:** after the plugin's layer and page changes,
  undo was not available.
- **Element numbers change.** Inserting elements and saving can renumber a page (a tag's number
  textbox got a lower `numInPage` than strokes written before it), and NOTE replaces a textbox the
  user edits (it comes back with a new number). A number is only valid until the next insert,
  edit or save; nothing stores one.

- **Pen-ups reach the plugin with its card closed** (`event_pen_up`, A5 X): one call per stroke,
  right after it, with an array of one element: `uuid`, `numInPage`, `pageNum` (0-based), `type`
  (0), `layerNum`, `recognizeResult` (the stroke's rect, as for elements read from a page),
  `maxX`, `maxY`, `thickness`, `status`, `stroke`, `angles`, `contoursSrc`
  (technical-design-ink-timing-probe.md §9).
- **The plugin's timers stop while its view is closed.** `setTimeout` and `setInterval` didn't
  fire with the card closed - neither while the user wrote nor in pauses of up to 29 s, with the
  pen lifted away or resting on the page - and fired a few seconds after the user opened the
  plugin view (A5 X, technical-design-ink-timing-probe.md §11). Pen-up events and the plugin's
  own calls to NOTE go on meanwhile. Any wait on a timer (the 0.9 s after the lasso closes, for
  one) lasts until the view opens again (seen: 41 s, 80 s). With the view closed, drive work by
  pen-ups and by the chain of NOTE calls only. The plugin's life events mark it: timers stall
  from "no view" (state 3) until "view shown" (state 2).
- **What sends a pen-up** (A5 X, technical-design-ink-timing-probe.md §11): every pen and marker
  stroke; a stroke turned into a shape (type 700, rect all zeros, the shape in `geometry`); the
  lasso's own trail (type 0, thickness 200, gone again right after). Erasing, undo, redo and
  moving strokes with the lasso send none; a moved stroke returns with a new id or place and a
  new number.
- **A pen-up's elements are accessors**: `stroke.points`, `angles`, `contoursSrc` are SDK
  `ElementDataAccessor`s; the points read by uuid at once (24-49 ms for 59-357 points), in pen
  coordinates (`maxX` 20967 × `maxY` 15725, x along the page height: page x = (maxY − y) · width
  / maxY, page y = x · height / maxX). The element cache and the points by uuid still answer for
  an erased stroke.
- **A uuid names a read, not a stroke** (technical-design-ink-timing-probe.md §11): the same
  stroke has one uuid in its pen-up and others in each read of the page or the lasso. A stroke is
  known by its number on the page and its place; a lasso move gives it a new number and place.
- **Some file reads show the note as last written.** `getElementNumList`, `getElementCounts` and
  `getElement` don't contain strokes written since NOTE last wrote the page (seen: not after
  30 s); `getElements` for the open page does. Drawing a lasso appears to make NOTE write the
  page (the look-back by `getElement` finds a mark written just before).
- **A page just written may be read as it was before.** After `insertElements` on the page open in NOTE, a
  `getElements` right after it didn't show the new textbox, though it was on the page (A5 X, seen
  as "did not keep the new text"; how long it takes isn't measured yet: `note.readLate` and
  `write.waited` in the timings). `noteReader.ts` and `note/pageWhen.ts` read again after short pauses before
  they believe that a write is missing.
- **Inserting text boxes is slow.** Two number text boxes took 1.9–2.7 s to insert, two geometry
  polygons 0.6–1.1 s (A5 X, one `insertPageElements` each). Strokes written during an insert
  and the save after it are dropped by NOTE's reload.
- **`saveCurrentNote` can answer `success: true` with `result: false`.** The SDK documents
  `result` as "true = saved, false = save failed", so the plugin treats `result: false` as a
  failed save and stops the apply (`saveSucceeded` in `supernote/sdkResult.ts`). An answer without
  `result` counts as saved and is logged once per session (`[SdkResult] save: no result`).
- **The plugin's own file calls hold up its calls to NOTE.** While the plugin wrote its index
  (8 file calls, 1.5–2 s) a `getCurrentPageNum` took up to 1.8 s and the insert ran late; after
  it, the same call took under 20 ms. Plugin file work belongs outside a tag.

## 4. Text measurement

- **Textbox fonts** are reported as a file path in `textBox.fontPath`, in one of three places:
  the system font in `/system/fonts/` (for example `DroidSansFallbackFull.ttf`), fonts the user
  installed in `/storage/emulated/0/MyStyle/fonts/` (for example
  `TilmanHandwriting1-Regular.ttf`) - both load directly - and the fonts Ratta ships in the NOTE
  app's folder `/storage/emulated/0/.data/fonts/` (for example `851tegakizatsu.ttf`).
- **Plugins may not open files in `/storage/emulated/0/.data/`.** `File.exists()` and
  `canRead()` report true, but `Typeface.createFromFile` fails with "Font not found" and a
  `FileInputStream` with "Permission denied". `FileUtils.copyFile` of `sn-plugin-lib` is plain Java
  in the same process and fails the same way; no SDK call returns a textbox's font.
- **The fonts Ratta ships** (such as 851tegakizatsu) have no copy that plugins can read; the user
  can put one in `MyStyle/Manuscript/fonts/` under the same file name (851 Tegaki Zatsu 0.883
  from the author's site matches the built-in font). `TextboxMetricsModule.kt`
  tries the textbox's path, then `MyStyle/fonts/<name>`, then `MyStyle/Manuscript/fonts/<name>`
  (`src/domain/fontPaths.ts`); its `typefaceStatus` says which one loaded. Without a font,
  Android's default typeface lays the text out about 12 % narrower and with a different line
  height than the NOTE app, and every flow that measured that way shows a warning.
- **Font folders a plugin can list:** `MyStyle/fonts` and `MyStyle/Manuscript/fonts` (`RNFS.readDir`).
  It can't list Ratta's fonts or the system's: `.data/fonts` answers "not allowed to access
  sdcard path outside whitelist", `/system/fonts` "not allowed to list system directory" (A5 X,
  Chauvet 2610091001). A Ratta font's name is only known from a textbox that uses it or from a
  copy in `MyStyle/Manuscript/fonts`.
- **A font copied into `MyStyle/fonts` is offered by NOTE's font picker at once** (no reopening,
  no restart), and a textbox set to it gets `fontPath`
  `/storage/emulated/0/MyStyle/fonts/<file name>`. NOTE's bold flag (`textBold` 1) on such a
  font looks good enough for headings (Andika, size 52).
- **Loading a font file** for a measurement takes 5-60 ms, but sometimes over 1 s for a file just
  copied or not read for a while (seen for Andika, 0.8 MB, and a 34 KB user font); the native
  module keeps each loaded typeface for the session. A check over many fonts runs row by row,
  not in one blocking call.
- **"System font" is `/system/fonts/DroidSansFallbackFull.ttf`.** A textbox the user sets to the
  system font (or edits) gets this `fontPath` and about 48 px per line at size 36. A textbox
  written without a `fontPath` (older imports) is drawn in a narrower font with tighter lines,
  until the user edits it. New textboxes from the plugin get the system font's path, and a
  textbox without one is measured in it (`NOTE_SYSTEM_FONT_PATH`).
- The NOTE app wraps textbox text a little earlier than an Android `StaticLayout` of the same
  width. `supernote/textboxMetrics.ts` measures with a width reduced by 37 px
  (`widthAdjustment`), calibrated on the device (A5 X, Andika 36): with 30 px a paragraph wrapped
  one word later than in NOTE, with 38 px a 13-line paragraph wrapped one word earlier from line 7
  on; 35–38 and 36–37 matched in the two cases. The native module measures letters in whole
  pixels unless Settings → Calibration → "Subpixel letter widths" is on; whether NOTE measures
  in whole pixels or in fractions is not known yet (issue #107; with fractions, that paragraph
  needs about 42 px). Each measurement's line breaks are in Write Diagnostic Data
  (`measuredLines`). Systematic measurement across fonts and devices: issue #89.
- The NOTE app draws every explicit empty line in a textbox taller than a `StaticLayout` does.
  `estimateTextboxHeight` in `supernote/textboxMetrics.ts` adds an extra step per empty line
  (`getExtraLineStep`).
- **Don't change the page right after closing the lasso.** `setLassoBoxState` (closing the
  lasso) makes NOTE reload and redraw the page layer, about 0.3 s on the A5 X2. A
  `modifyPageElements` sent within that time crashed NOTE natively twice (`stoi: no conversion`
  on its main thread, a SIGSEGV in its binder thread); NOTE closes and the DOC app comes to the
  front. The pen-edit tag waits until 0.9 s after closing the lasso (`LASSO_SETTLE_MS`).
- **Text is drawn inside a margin of the textbox.** NOTE starts a textbox's text about 15–18 px
  right of `textRect.left` (36 px font, A5 X2; 18 px with Andika 36 on the A5 X), and the line
  width is about 35–40 px less than the rect. Measurements place words from `textLeftX` = left + X offset + width adjustment / 2.

## 5. Unknowns and possible problems

Seen on the device, not yet understood; nothing in the plugin relies on them either way.

- **Strokes not drawn until a refresh.** After a tag (2026-12-06) the tagged handwriting
  disappeared for a while and came back with a page refresh. Earlier, without a save right
  before the insert and when rings and numbers went in with two inserts, the new numbers weren't
  drawn until a refresh. The data was always in the file. Unknown: which call leaves NOTE's screen
  behind (the insert's reload, the later `modifyPageElements` + save of the stroke tagging), and
  whether `reloadFile` or a page change would redraw it. Risk: the user takes strokes for lost.
- **"No lasso action has been performed" (904) after a tap.** The lasso was gone when the
  plugin read it; the tag ended as "nothing lassoed" after 4.9 s. Unknown: when NOTE drops the
  lasso after a toolbar tap, and why giving up took that long.
- **"105: No note-related app is bound."** `modifyPageElements` refused now and then, also for
  the later stroke tagging (1 of 15 tags). Unknown: which state of NOTE or the plugin causes it;
  the stroke tagging tries again twice, 5 s apart.
- **Plugin file writes are slow.** Writing the 90 KB index (4 file calls) took 1.0–1.7 s,
  one `writeFile` of a small file 25–35 ms. Unknown: which call costs the time (size, the
  rename, `stat`), and whether file calls and NOTE calls share one queue in the host.
- **Strokes lost while the lasso is read** never reach the plugin as a pen-up; strokes written
  during an insert and the save after it are dropped by NOTE's reload but were seen as pen-ups.
  Unknown: whether the lasso read can be shortened further, and whether a dropped stroke could
  be put back from its pen-up without surprising the user.
