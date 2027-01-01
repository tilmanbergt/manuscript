# Manuscript - design overview

> **About this document.** How the plugin is built and why: the flow from a button press to a
> changed note, the layers, the features and where they live. Living document:
> present tense, no history, no plans. Update it in the same change that moves a responsibility
> or adds a module. The binding rules are in `DEVELOPMENT-POLICY.md` §3.

The plugin is organized around the Supernote plugin workflow - a button press, a preview, a
confirmed change to the open note - rather than around a generic editor architecture.

## 1. From button press to changed note

1. A toolbar button press enters through `index.js`, where every button is registered: the
   lasso toolbar (the Textbox Tools panel and the pen-text tag) and the NOTE toolbar (Manuscript, import a text file, export DOCX). The
   button ids are in `src/domain/buttonIds.ts`.
2. `src/supernote/pluginRouting.ts` receives the press and forwards it into React Native as an
   event; a press that arrives before the app listens is kept as pending and picked up at start.
3. `App.tsx` makes sure the file permissions are granted (`screens/PermissionScreen.tsx` asks again
   when they are not), then routes the button to a screen: the
   Textbox Tools panel, the Manuscript card, the import view or the
   export screen.
4. The action flow in `src/actions/` builds a **preview**: it reads the lassoed or page elements
   through `src/supernote/`, lets `src/domain/` compute what would change, and the screen shows it.
5. After the user confirms, the flow writes a **backup** of the affected text when Settings →
   Export → Create a backup before changes is on (off by default; `backupBeforeChange` in
   `src/storage/backupFile.ts`: a JSON file in the plugin folder, the payload built only then),
   then changes the page elements through `src/supernote/` and saves the note. The result message
   names the backup file if one was written. Only the 3 newest backups of the last 14 days are kept.

## 2. Layers

The code under `src/` is split into layers; ESLint (`.eslintrc.js`) enforces which layer may
import which (`DEVELOPMENT-POLICY.md` §3).

| Layer | Holds | Imports |
|---|---|---|
| `domain/` | Pure logic and its types: text splitting, edit plans, marker recognition math, pagination, import planning, export classification, backup payloads. No React Native, no SDK, no I/O. | `domain/` only |
| `utils/` | Cross-cutting helpers: the logger every layer above `domain/` writes through (`log.ts`), the edit-marker diagnostics trace (`editMarkerLog.ts`), the session's errors and warnings (`errorLog.ts`, installed in `index.js`). | `domain/` |
| `supernote/` | Everything that talks to the device: `sn-plugin-lib` calls (`noteElements.ts`, `pageElementInsert.ts`, `noteTextInsertion.ts`, `noteTitles.ts`, `markerStrokeRead.ts`), the native measurement (`textboxMetrics.ts`), routing and permissions, and the plugin's only network call (`httpFetch.ts`, Import from URL). | `domain/`, `utils/` |
| `storage/` | File I/O: paths in the plugin folder (`pluginFiles.ts`), backups (`backupFile.ts`), files into EXPORT (`exportFile.ts`), the import text file (`importFile.ts`), DOCX (`docxExport.ts`), pen edits (`penEditStore.ts`). The plugin's own JSON files (settings, backups, records) are written through a temporary file (`jsonFile.ts`). | the three above |
| `actions/` | The flows behind the buttons: preview, backup, change. They call the SDK only through `supernote/` and import only its types. | everything above |
| `ui/` | Shared building blocks of the screens: `ScreenFrame`, `StatusLine` (the message over the body's lower edge, technical-design-bottom-strip.md; its kinds are `frameStatus.ts`), `useBusyAction` (busy flag, progress and status of a screen's one action), `PillButton`, the choice controls (below), `Checkbox`, paging (`pagination.ts`, `PagedSection`, `PagedText`), `HelpOverlay`, `MarkHelp` (Getting started and the edit-marker help with pictures, technical-design-mark-help.md), `ErrorBoundary` (in `ScreenFrame`: a screen crash shows a card with Write Diagnostic Data), `NumberField`, `theme.ts` (technical-design-calmer-screens.md). | everything above |
| `screens/` | One file per screen or dialog. | everything |

An action has three parts: what changes (`domain/`), reading and changing the note
(`supernote/`) and files (`storage/`). `actions/` ties them together; an action that needs no
file doesn't import `storage/`.

`domain/textboxModel.ts` holds the page shapes the pure logic works with (`Rect`, `TextboxData`,
`PageElementData`, the element type constants). They are structural subsets of the SDK types, so
SDK values pass into domain functions unchanged; `supernote/domainTypeChecks.ts` makes the type
check fail if the SDK types drift away from them.

The choice controls in `ui/`:

- `TextChoices`: a choice of a few options, drawn as text with the chosen one underlined
  (Import, Export, the folder setup, a paragraph's Level and Status in the Review's panel, the
  export rules' Any · Yes · No with `size="small"`).
- `CountTabs`: the tabs of a screen, each with its count.

## 3. Features

### Screens and `App.tsx`

`App.tsx` owns permissions and button routing (Textbox Tools on the lasso, Manuscript in NOTE);
it opens one screen per button, keyed by the press,
so a screen opened again starts fresh. The button listener subscribes once and calls the latest
router through a ref. Screens are built on `ui/ScreenFrame.tsx` and own their state in a hook next
to them: `screens/manuscript/` (the Manuscript card, tabs Review · Thinking · Files · Settings: `review/ReviewTab.tsx` shows one page at a time as it will read (`review/PageBody.tsx`, in one column of text: every paragraph at the same left edge and width, wrapped by the view itself with the note's own line breaks, sizes relative to the page's body text, `domain/pageView/flowLines.ts`; the lines the text layout reports give each line its changes; its frame and sign column `domain/pageView/pageFrame.ts` `flowFrame`, To decide under the text `domain/pageView/pageDecide.ts` drawn by `review/DecideList.tsx`; a full page steps down to a readable minimum, `FLOW.steps`, and what doesn't fit goes to further parts of the page, `domain/pageView/pageParts.ts`) with a panel over the right side for what was tapped: a change (`review/panel/ChangePanel.tsx` with `changeParts.tsx`; its handwriting `review/panel/Handwriting.tsx`, sized by `domain/handwritingFit.ts` and shown larger left of the panel by `ui/HandwritingZoom.tsx`), a To decide item (`review/panel/DecidePanel.tsx`), a note (`NoteSide.tsx`), a paragraph tapped in the left margin (`review/panel/ParagraphPanel.tsx`: status, level and a heading's text) or the contents (`review/panel/ContentsPanel.tsx`, `domain/pageView/contentsList.ts`); `review/useReviewNav.ts` holds the page and the panel's subject, with ‹ Page › ‹ Edits › and the contents button in the footer (`review/ReviewNavBar.tsx`); the footer's buttons are `domain/footerButtons.ts`, which message the status line shows `cardStatus.ts`; the review's state is `useManuscriptReview.ts`, composed of `review/usePenEdits.ts`, `review/useReviewOptions.ts` and `review/useReviewWrites.ts`; the Files tab is `files/`, Settings `settings/`; the page states are `domain/manuscriptPages.ts`; the outline is `domain/outlineModel.ts` (what a block is: a file's divider, a heading by the heading rule — `domain/headingRule.ts` — or a paragraph; statuses in `storage/blockStatusStore.ts`, block tags `domain/blockTag.ts`), the contents `domain/outlineContents.ts`, planned levels, heading texts and Clean up `domain/outlinePlan.ts` (moves, set-asides and deletes are still planned there, with no screen for now), their new places `domain/outlineLayout.ts`, and `actions/outlineChange.ts` checks and writes them (planned by `domain/note/plans/outline.ts`, see The note in memory); `outline/useOutline.ts` reads the outline and holds the plan, `outline/LevelChoice.tsx` asks how subheadings change; with the shared light controls `ui/TextChoices.tsx`, `ui/ActionBar.tsx`, `ui/TextLink.tsx`, `ui/EditableText.tsx` (a text edited where it stands), `ui/EmptyState.tsx` and the symbols in `ui/glyphs.ts`; what was read is kept in memory by `actions/manuscriptCache.ts` with a page fingerprint, `domain/pageFingerprint.ts` - per note the page numbers and a pool of readings by fingerprint, which survives inserted, deleted and moved pages (a reading is reused only when the page sync changes nothing and its pen edits are the page's entries; one from another page number takes the new one, `relocatePreview`), and the pages the plugin created (import, Outline apply, Clean up), shown as done until checked; a page with no tagged text and either no textbox or no stroke is quiet (`domain/quietPage.ts`) and shows as done from its elements alone; `usePageChecks.ts` checks the cached pages again and probes every other page in the background (a probe never runs the analysis, so a page that needs it stays "?"); timings are `utils/perf.ts`, summarized in the report of `actions/problemReport.ts`), `screens/tools/` (the lasso screen),
`screens/import/` (Import with the page drawing) and `screens/export/` (Export), both opened as
sub-screens from the Manuscript card's Files tab. Every sub-screen (Settings, Import, Export) is
local state of its screen, whose hooks stay mounted underneath, so going back keeps the preview;
after an import the card starts over (a new key), so everything is read from the changed note. A
note without textboxes opens on Files (`actions/noteContent.ts`).

**One page layout** (`domain/pageLayout.ts`): margins (by default room for handwriting on the
right and at the bottom), heading levels that start a new page, the space between blocks and the
larger space above a heading; kept in `settings.layout` and edited in Settings → Layout. **One
stacking rule** (`domain/blockStacking.ts`, technical-design-fonts-layout.md §3.1) places blocks
down the pages for the import (`blockPagination.ts`), Clean up layout (`cleanupLayout.ts`
`layoutCleanup`), an outline apply (`outlineLayout.ts` `layoutRebuild`) and the aside area
(`layoutAside`): a block that doesn't fit or starts a page (a linked file's divider, a heading of a
level set to break) goes to the next page, and a heading goes with the block after it rather than
end a page alone. The import and Clean up give blocks the layout's spaces; an outline apply keeps each
block's own gap, as it moves blocks without re-spacing them. **One style source**
(`importSettings.ts` `styleForLevel`): a level's size and weight and the one **text font**
(`structure.fontPath`), for the import, a level change and Clean up. The font is
chosen in Settings → Layout → Font for text (`domain/fontChoices.ts`, `actions/fontChoices.ts`,
`screens/manuscript/settings/FontSection.tsx`): Andika (bundled as a Metro asset,
`supernote/bundledAsset.ts`, copied into `MyStyle/fonts` on Install), the user's fonts, the system
font and the Supernote's own fonts known from a copy or from the note; each is checked once with
the native measurement, and one the plugin can't load can't be chosen. **Clean up layout** (`domain/cleanupLayout.ts`, `domain/note/plans/cleanup.ts`)
is a planned outline change (Settings → Layout, applied with the card's button there) that lays the whole note or one linked file out again: full width, the
style of each block's kind and level (the import's role styles), blocks too tall for the area cut
into pieces (tags keep `s`/`i` with `p`), pieces cut before joined first; for one file pages are
inserted or removed before the next file (`supernote/noteTextInsertion.ts` `insertNotePages`,
`removeNotePages`); handwriting stays where it is. It is planned on its own and written by the same writer as the Outline plan.

What the plugin remembers between sessions - the import settings, the page layout, the export
scope and rules, the edit-marker calibration, the structure's heading settings, the keyboard - is `domain/settingsModel.ts`, stored by `storage/settingsFile.ts`
as `settings.json` in the plugin folder: read once at start (before the first screen), written
1 s after the last change, read field by field so a bad value never resets the rest.
`src/domain/textboxActionKinds.ts` holds one label and one progress text per action kind
(`ACTION_LABELS`, `ACTION_PROGRESS_LABELS`) and the lasso screen's order (`ACTION_ORDER`).

### Textbox actions (`actions/textboxEdits.ts`)

Direct textbox editing: split by sentence, split by paragraph, join in reading order, clean
repeated spaces, remove manual line breaks. The flow finds the textboxes
in the lasso, `domain/textSplitting.ts` computes the new texts, `domain/textboxEditPlan.ts` the
preview of every action at once (with the reason an action can't be chosen), the new textboxes
and the checks that the result fits the page without colliding with other elements; the new textboxes are sized through the native measurement.

### Edit markers (`actions/markerPageAnalysis.ts`, `actions/markerApply.ts`, `domain/marks/`)

Handwritten edit markers on textboxes: a delete marker is a line through words; a replace marker
is a delete line plus a small loop; a < or >, or a step mark with a second
upright (_||‾), breaks a paragraph; a ∧ or V with a cross inserts a space; the swap mark (a line
above one part and below the next, joined by a vertical, in one stroke or in three pieces across
lines) swaps two parts. The fine marks work letter by letter: a strike with a vertical at each end deletes
exactly what is between them (with a circle too, the tagged text replaces it), a slash marks one letter, an arc under or over a
gap closes it, two arcs close a gap at a line end or join two paragraphs (`domain/paragraphJoin.ts`),
and a ∧ or V with a filled circle between its legs (or just past their ends) puts in the punctuation drawn in it
(`domain/punctText.ts` places it by its type; what the plugin can't read waits for the user's pick
in the review). Freehand strokes and the Supernote straight-line tool are both recognized.

The marks are read in two pure passes (`domain/marks/`, technical-design-mark-dialogue.md §2):

- **Pass 1, what the strokes are**, from the strokes alone: the stroke as read (`markStroke.ts`),
  a reading (`reading.ts`: kind, strokes and their roles, anchors), one file per shape family in
  `marks/shapes/` (`strike.ts` with the verticals and the loop, `slash.ts`, `caret.ts` with the
  step, `space.ts`, `punct.ts`, `closeUp.ts`, `swap.ts`) and `marks/pass1.ts`, which reads them for
  all three callers: the tag's look-back (`readLookBack`), Select mark (`readDeclared`) and the
  review (the family readers, `readMarks`). A reading is stored with a pen edit as the
  `PenEditMark` (`marks/storedMark.ts`).
- **Pass 2, where they act**, from readings and measured textboxes (`textboxView.ts`): one file per
  kind of place in `marks/place/` (`point.ts` for carets, `paragraph.ts` for splits, `strike.ts`
  for the words a strike covers through the hit-testing core, `exact.ts` for letter-exact edges,
  `slash.ts`, `closeUp.ts`, `swap.ts` - a swap piece is read against a line - and `here.ts` for
  Insert right here), the place type (`place.ts`) and `marks/pass2.ts`: `placeReading` for one
  reading, `resolvePage` for a page in the review's order of consumption, where a reading that
  doesn't place leaves its strokes free for the later families.
- **Changes**, from pass 2's marks: `marks/changes.ts` makes one `Change` per placed mark (kind,
  textbox, range, strokes, the pen edit giving its text, the kind's own data) and one per insertion
  placed at its caret. `marks/kinds/` is the catalogue of kinds of change (`index.ts` `KINDS`): for
  each, its name (`changeLabel`), its margin sign, whether it is a place or a range, and how it is
  resolved inside its textbox (one file per family: `textRange`, `insert`, `split`, `space`,
  `punct`, `closeUp`, `swap`, `join`). `marks/assemble.ts` puts the page together: the ranges
  after the nudges, each change by its kind, then swaps, then joins, then the paragraphs as they
  will read, the new paragraphs, the apply plan and To decide; its output holds each
  `ReviewChange` (the change with its pen text, status and edges) in reading order. A new kind of
  mark touches pass 1, pass 2, `changes.ts`, its kind file and its line in `KINDS`.
  `marks/markNames.ts` holds the one name of each kind of mark; the help (`domain/markHelp.ts`),
  To decide and the review use it.

**Linked marks and To decide.** A linked mark (its text has a number) is kept out of pass 1; its
stored reading (`marks/storedMark.ts` `readingOfStoredMark`, on its strokes as they are now) is
placed with pass 2 (`marks/linked.ts`): as a change, or "place open" with pass 2's reason and the
nearest sensible place. What the review can't make a change of is `toDecide`
(`marks/toDecide.ts`): place open, text without a mark ("?"), and unclear marks - strokes on or over
the text no family placed (strike-family scribbles close together over a line as one item), with
the readings pass 1 found; handwriting beside the text isn't listed. Ignore is remembered per note
(`storage/ignoredMarks.ts`: stored under the page, found again by the strokes' rect and hash on
any page of the note, also after pages moved). The user layer (`marks/userLayer.ts`: Here, ‹ ›, a chosen
reading) goes on top; a pen edit stores Here as `confirmed`. The Review lists To decide under the
page's text, with the whole text of tagged text, and opens an item in `review/panel/DecidePanel.tsx`; the
options an unclear mark offers and the edges and result of a place are `marks/decide.ts`.

`actions/markerPageAnalysis.ts` orchestrates one page: it reads the elements and strokes
(`supernote/markerStrokeRead.ts`), takes out tagged strokes and linked marks, runs pass 2 with lazy measuring -
`actions/markerMeasure.ts` measures a textbox once per review, only when pass 2 asks for it, and
locks textboxes whose font can't be read (their marks are ignored) - places insertions at their
carets and builds the preview in named steps; `actions/markerApply.ts` applies the plan;
`actions/markerCalibration.ts` keeps the calibration and the pages in the diagnostics trace (pass
2's trace is logged there). The other pure parts are in `domain/markerStrokes.ts`, `domain/markerText.ts`,
`domain/markerTypes.ts`, `domain/swapText.ts` (a swap makes the changes
inside its parts first) and `domain/edgeShift.ts` (one to three edges per change). The analysis
runs once; the preview is assembled from it, the tagged texts and the user's edge nudges (one
character at a time), so the review updates without measuring again. It gives every change in
reading order (by textbox, then by place); the panel names it with `changeLabel`. Each
textbox's paragraph after all its changes (`buildParagraphResult`, with the apply step's space
cleanup and where each change is in it) is in the preview's `results`; a test holds its plain text
equal to the plan's text. The side shows it paged, at the selected change (`focusResult`). Apply
applies the shown page's plans (`useManuscriptReview.applyPage`) or every read page's (`apply`).
Afterwards only the pages written are read again; every other read page is checked in the
background by its fingerprint and keeps its analysis and choices when unchanged
(`domain/manuscriptPages.ts` `afterWrite`; the same after a level change or Clean up, for the page
shown).
`actions/editMarkerDrop.ts` takes changes off the page without applying them.

**Pen edits** (`actions/penEditTag.ts`, `actions/penEditReview.ts`, `storage/penEditStore.ts`,
`domain/penEdit*.ts`): the "Insertion or Replacement" lasso button tags handwritten new text. The
mark written just before it (a replace mark or a caret, pass 1's `readLookBack`) decides what it
is; badges with a number on the page show which text belongs to which mark (a circle the user drew
near the mark right after it holds the number, `marks/shapes/numberCircle.ts`; else the plugin's
small ring beside the mark, clear of the text, `marks/markSign.ts`). Numbers are given at link time and count only the page's linked
texts; text without a mark shows "?" (`number: null`), and the index entry is in memory and in
`pen-edits/pending.json` before anything is put on the page; `storage/penEditStore.ts` keeps the
index in memory and writes the file a moment later, never while a tag runs. A lasso that holds a
textbox, or the mark along with the text, is not tagged (`actions/lassoCheck.ts`): the card says what
to lasso. New numbers, "?" and
"C" are drawn lines (geometry, `domain/digitGlyphs.ts`); older pages keep number textboxes. A snippet without a mark can be given one later (Select mark, pass 1's
`readDeclared`, which turns its "?" into the next number; or Pick a mark in the Review, which hands
the strokes of a free mark the Review found to the same steps, `actions/attachMark.ts`,
`domain/marks/pickCandidates.ts`), or go in as a new paragraph
where its handwriting starts (Insert right here, `domain/marks/place/here.ts`, offered on the "No
mark found" card and under To decide). The tagged strokes and a picture are stored in the plugin folder (`pen-edits/`);
the review recognizes them while it is open and the user can edit the text in place. A recognized
text is never thrown away by the plugin: Recognize again keeps the earlier text and correction until
a new text arrives and keeps them when the new reading fails (`storeTagReading`). A reading stopped by
a cancel (the Review closing cancels NOTE's recognizer, also a background recognition it didn't start)
stores nothing: the text stays waiting and is read again (`domain/recognitionReading.ts`). Tagging the same
handwriting again takes over a dropped or lost text's text and correction (`inheritedText`).
An entry's page is only a hint: page numbers change when pages are inserted, deleted or moved.
Every page read syncs the index with the badges on the page (`domain/penEditSync.ts`): an active
entry whose badge is missing from its page becomes `lost` (shown nowhere), and an entry whose
badge is on the page belongs to it, also when it was lost or dropped by an older build's sync. A
user's Drop (`dropReason: 'user'`) and an applied entry never come back. Lasso copy, page copy and
note copy keep `userData`, so a tag can be on a page more than once and on several pages: each
badge is an occurrence. The sync pairs the badges of a tag with the original and its copies,
nearest first (`at` is where an occurrence's badge was last seen, `iconRect` stays the tag-time
anchor); an entry recorded on another page is moved here, or - when its badge is still on its
recorded page, which the sync reads first (`syncQuestions`) - copied: a new entry `<id>-c<n>` with
`copyOf`. A copy keeps the original's number and text; its recognized text is stored on every
occurrence, its strokes and picture are the original's (`storageId`). Everything that acts on one
occurrence's elements (resolving, Apply, Drop, number, sign) takes the elements nearest to its
badge (`domain/penEditOccurrence.ts`). Reads and writes of a page are kept apart
(`domain/pageWriteGate.ts`, `actions/pageWrites.ts`, technical-design-ink-timing-probe.md §3): the
lasso actions hold the page-write gate from the tag on the strokes to the save, a page read for the
Manuscript card waits for it, and the sync never marks an entry lost that was created after the
page was read.

**Comments and images** (`actions/noteTag.ts`, `screens/penEdit/NoteKindCard.tsx`,
technical-design-comments-images.md): the "Comment or Image" lasso button keeps handwriting as a
note - a pen-edit entry of kind `comment` or `image` that needs no mark and never becomes a change.
It looks for no mark: the lasso is read, the small card asks Comment · Image, and only the choice
writes the entry, the tag on the strokes and the sign (a speech bubble with "C" or a plain double
frame, `domain/penEditTags.ts` `snippetSign`; circles stay for the numbers of tagged text). Both
lasso buttons write through `actions/sidemarkWrite.ts`: lasso snapshot and picture, the wait after
the lasso closes, the tag on the strokes, the index entry before the sign, and the sign; the
source of the handwriting is the lasso or a bracket find (`SidemarkSource`). **Text in brackets**
(technical-design-bracket-text.md): `[` and `]` drawn one right after the other around handwriting,
with `+` (a new paragraph right here, the pin) or a small circle (the text of the mark right before
it) left of `[`, need no lasso. `domain/marks/shapes/bracket.ts` reads the shapes from points,
`domain/bracketFind.ts` the text, sign and mark; `actions/bracketSettle.ts` writes each find as an
entry when the Review reads the page (`markerPageAnalysis.ts` `readPage`, before anything else),
the brackets and sign tagged with role `frame` (they go with the handwriting). Without a sign, or
with a circle but no mark, the entry is "?" with its reason (`bracket` on the entry).
Its picture is cut from a picture of the page behind the recognitions (`actions/handwritingPicture.ts`);
until then the Review's panel draws the stored strokes (`domain/strokeDrawing.ts`, thinned by shape),
says that the picture is being prepared and swaps it in when it is done; Try again cuts a missing one anew.
`actions/sidemarkConvert.ts` changes a sidemark without a link between "?", comment and image
(`domain/penEditModel.ts` `convertSidemarkEntry`): the entry first, then the sign
(`supernote/penEditElements.ts` `replaceSnippetSign`), set back if the sign can't change.
A note belongs to a paragraph (`domain/notes/paragraphOf.ts`): of its own page, region (text or
aside area) and linked file, the one it overlaps most in height, else the nearest above, else the
nearest below; a paragraph the user chose is stored as its block id (`actions/noteEdit.ts`, which
gives the textbox a block id only then, `actions/blockStatus.ts` `ensureBlockId`) and wins while
it is in the note. The Review reads a page's notes with their paragraphs after pass 2
(`actions/notesRead.ts`, on the textboxes already read; a stored paragraph on another page is
looked for there) into the preview base (`notes`, `paragraphs`), and stores a moved note's new
place in the index. The Review shows their signs in the page's column and opens one in `NoteSide.tsx` (`useNotes.ts`); every action writes at once
(`actions/noteEdit.ts`: paragraph, Done, place, Drop, Update image; `sidemarkConvert.ts` for Use as
text) and the page is read again. A note without a paragraph on its page is a To decide item
(`noParagraph`). The outline counts each block's notes for the whole note from the index and its
own scan (`domain/notes/outlineNotes.ts`). Apply removes signs only of the entries it applies
(`penEditElementNums` filters by id), so notes and their signs stay; the "C" textbox carries the
pen-edit tag, so the export and the write-back skip it (`isPenEditNumberElement`).

**Housekeeping** (`domain/housekeeping.ts`, `storage/housekeepingStore.ts`,
`actions/housekeeping.ts`) keeps the plugin folder small: once per JS context, a few seconds after
the Manuscript card shows its first list, it removes pen edits applied more than 3 days ago
and dropped more than 30 days ago (entry and folder; `doneAt` says when; a folder stays while a copy
uses it), lost ones only once their note no longer exists, 30 days after `lostAt`, pen-edit folders without an entry and broken indexes
older than 3 days, and lasso pictures left in `pen-edits/tmp/` for more than a day. Backups are
pruned after every backup write. Unlinking a file removes its two text copies; exports remove
their temporary file after the copy into EXPORT. Settings → Diagnostics → Storage shows the plugin
folder's size and runs it on demand (Clean up now).

The lasso actions that write onto the page (tagging, Select mark, Comment or Image) keep a
**tagging step log** (`actions/tagStepLog.ts`, `storage/tagStepLogFile.ts`,
technical-design-mark-number-circles.md §10): a line per step with its time, kept in memory while
the tag runs and appended to `tag-steps.jsonl` in the plugin folder once no tag holds the host
work; with "Write each step at once" each line is on disk before the call to NOTE it names (for a
crash). On unless switched off in Settings → Diagnostics. **Calm tagging**
(technical-design-pen-up-record.md, technical-design-drawn-numbers-and-index.md) lives in
`actions/penUpRecord.ts` (every pen-up with its points, in memory; `domain/penUpRecord.ts`,
`domain/penCoordinates.ts`), `actions/markFromRecord.ts`, `actions/backgroundRecognition.ts`,
`actions/deferredStrokeTag.ts` (strokes tagged by place once the pen rests, and the loss counter)
and `actions/hostWork.ts` (the plugin's own NOTE requests outside a tag, one at a time, held while
a tag runs); Settings → Diagnostics → Calm tagging shows the loss line and the fallback switches,
and Write Diagnostic Data has a `calmTagging` section with their counts. Every stage of a marker preview is also recorded in memory (`utils/editMarkerLog.ts`), and every
warning and error (`logWarn`, `logError`, and React Native's own) goes into a ring of the session's newest 50 (`utils/errorLog.ts`).
**Write Diagnostic Data** (Manuscript → Settings → Diagnostics, technical-design-release-readiness.md
§4) writes one JSON file to EXPORT - only when the user taps it: build label, device, the open
note's name and size, settings, that trace (with the stroke's raw sample points next to the
points recognition used), the open note's pen-edit entries in every state, every page's layers
and tagged elements read at that moment (`domain/reportSections.ts`), the page sync's decisions
(`utils/penEditSyncLog.ts`), the newest lines of the tagging step log, the timings and the
session's errors, built by
`domain/problemReport.ts`. With "Keep the raw recognized text" switched on, each reading also
stores the recognizer's answer as the host gave it (`PenEditRecognition.raw`), and the pen-edit
entries list it as `recognizedRaw` beside the text. Its page numbers count from 1 except in the marker trace
(`pageNumbering`). Without "Include the text of this page" every text preview is replaced
by its length and every path by its file name. Settings → About shows the version, build, commit and device from
`src/generated/buildInfo.ts` and What's new from `src/generated/changelog.ts`: the CHANGELOG's
Unreleased section (not in a release build) and the newest versions, three in all, written by
`scripts/version.mjs` and turned into paged text by `domain/aboutText.ts`.

**Getting started and the cheat sheet** (technical-design-release-readiness.md §5, §6): the help
behind "?" in Manuscript starts with `GETTING_STARTED` (`domain/markHelp.ts`), paged by
`domain/markHelpPages.ts`; it opens by itself once while `settings.onboarding.seen` is false.
"Put cheat sheet on this page" writes the bundled `CHEAT_SHEET` PNG to the plugin folder and
inserts it with `supernote/noteImage.ts` (`actions/cheatSheet.ts`), or copies it to EXPORT.

### Text import (`actions/textImport.ts`)

Import of a UTF-8 text file from any folder, chosen with the Supernote file selector
(`supernote/fileSelector.ts`, `.txt` only, opening in the note's folder, else the last file's, else `INBOX`), into textboxes.
Every import reads the file with one reader, `domain/sourceBlocks.ts` `parseSourceBlocks`: it
splits the file into frontmatter, headings, paragraphs, lists and protected blocks (code, math,
tables, quotes, HTML, comments, embeds, rules), each with its span in the original text. A
paragraph ends at a blank line, or with "Each line" (`lines: 'each'`) at every line; headings,
lists and protected blocks keep their extent either way. `domain/importParsing.ts`
`sourceImportBlocks` makes one textbox per block, headings in their level's style; the blocks are
paginated over the current page and new pages as needed (`domain/blockPagination.ts`, the height
measurement passed in, so it is tested without the device). An import that isn't linked brings a
protected block in as an ordinary paragraph with its text. Settings and paths are in
`domain/importSettings.ts`, the page plan in `domain/importPlan.ts`. The preview carries the first
planned pages, which the Import screen draws to scale; it runs by itself 500 ms after a settings
change.

**Linked import** (`technical-design-source-link.md`): with "Link to file", every block becomes
one textbox (protected ones a framed placeholder) with a
block tag (`domain/blockTag.ts`: source, block, piece, placeholder). The file's record - path,
original text, blocks, and `lines: 'each'` for a file read line by line - is written first to
`<plugin folder>/sources/<id>.json` (`storage/sourceStore.ts`). `domain/sourceExport.ts`
regenerates the file from the note's textboxes and the original; a new or moved block is separated
by a blank line, or by one line break in a file read line by line. A block too tall for a page is cut at line breaks and sentence ends,
each piece keeping its own line breaks; on write-back its pieces are joined (a list item on a new
line) and the file's whitespace is put back wherever the words are unchanged
(`domain/textWhitespace.ts`), so an untouched cut block writes its original span.

**Linked files** (`technical-design-linked-files.md`): a note can hold several linked files. Each
starts with a divider - a textbox with the file's name (tag `k: 'f'`) under a NOTE title of ours
(tag `k: 't'`), so the files show in the note's table of contents. `domain/fileSegments.ts` gives
every file the textboxes from its divider to the next (a note linked before dividers existed keeps
its old reading by pages); `sourceExport.ts` regenerates each file from its segment. A note's
files and mode are kept in `sources/note-<key>.json` (`domain/noteLinks.ts`); a note that has
linked files gets more only linked and after its last page ("Add a file to this note").
`actions/titleSync.ts` `syncTitles` puts our NOTE titles right on given pages — over every
divider and every heading of the levels set in Settings → Layout (`domain/noteTitlesPlan.ts` plans
it, tag `k:'t'` with the file or the level; `supernote/noteTitles.ts` writes them) — after an
import, an Outline apply, Clean up (every page, unless switched off) and on Restore titles, always through
`actions/ownElements.ts` `syncOwnElements`, which puts our links right too; a page that
fails doesn't stop the others and is named in the message; titles the user made are left alone there (an
Outline apply and Clean up take them over first, see "One heading rule" below). Manuscript reads the note's files with their states
(`actions/linkedFiles.ts`, `domain/fileState.ts`: in sync, changed here, changed in Obsidian, …,
through the outline's scan and cache) in the background (`screens/manuscript/useLinkedFiles.ts`)
and writes every file that changed here after every change of the text (the setting `linkedFiles.alsoUpdate`, Files tab) or from Update file: a fresh
scan, one question about deleted protected blocks for all files, the check that a file didn't
change outside (fingerprint in its record), then `storage/sourceFile.ts` writes through the
host's copy or directly and reads it back. A file that can't be written is named; the others are
written.

**The aside area** (`domain/noteRegions.ts`, the one place that knows where it starts): the end of
the note from the aside divider on — a textbox "Set aside" tagged `k:'a'` with a NOTE title of
ours, or the title of a thinking page (below). Position decides: nothing below the divider is in any file (`fileSegments.ts` cuts the last
file there; a file's blocks found there count as set aside in `sourceExport.ts`), nothing there is
exported (`exportClassification.ts` `textPartOf`), and a textbox moved above it by hand is text
again. A divider pasted into the text (another one of the same id later in the note, a textbox above
it on its page) counts as text. Notes set aside before the divider existed are read by their `a` tags until an Outline
apply gives them a divider. In the outline the divider is a block of its own kind that starts a
section like a file's and never moves or goes; `outlinePlan.ts` gives every planned block its
part by its planned place, and `outlineContents.ts` makes the area the last top entry with the
headings typed in it. `outlineLayout.ts` `layoutNote` lays the text and the area out apart:
text that grows gets pages inserted before the area; `actions/asideArea.ts` writes a new divider
(from an outline apply and from Clean up) and tells the import where the text ends, so an added
file goes before the area.

**The note in memory** (technical-design-note-model.md): the outline, contents, thinking pages, linked
files, fonts and every plan work on the note's pages kept as plain values (`domain/note/model.ts`,
`actions/note/noteStore.ts`). `actions/note/noteReader.ts` is the one way to read them: a page is read once
while the card is open, and again only after the plugin changed it. Every changing SDK call announces its
page through `supernote/noteWrites.ts`, so the store knows; with the card closed nothing counts as
checked. A change of headings, layout, status or thinking pages, Apply, Drop and an import are planned as a `NoteEdit`
(`domain/note/edit.ts`, planners in `domain/note/plans/`, pure) and carried out by
`actions/note/noteWriter.ts`, one edit at a time: save, find every textbox again (refused when it changed),
backup when asked for, add pages, add the new textboxes and see that they are there, only then change and
remove the old ones, titles and links, empty pages, and compare the pages with what they should hold.
When a step fails before old text was touched, what was added is taken back; after that, text may be there
twice but never missing, and the message says so. The lasso actions still write on their own.

**Shown first, written behind.** The card's changes are `NoteChange`s: a plan, and what follows once it
is written. `actions/note/changeNote.ts` plans one on the note as shown, shows it at once and
writes it in turn; until then the note as shown is ahead of the note in memory, which only holds what was read.
One that had to wait is planned again on the written note, so nothing is written from a guess.
When NOTE refuses one, it and those after it are taken back, with Try again unless a part is on the note.
An edit that adds or removes pages inside the note makes the next change wait, because page
numbers move. `review/useSaving.ts` shows the events on the pages (`domain/manuscriptPages.ts` `previewWhileSaving`; a page
being written keeps its signs, but they wait until it was read again), the outline follows by
`domain/note/follow.ts`, `useClosing.ts` holds Close until the queue is empty, and the linked files are written
once after the last change. The import, Restore titles and stored signs run through the same queue
(`inOrder`) but are not shown ahead.

**Thinking pages** (technical-design-thinking-pages.md) are parts of the aside area with a name:
their title is an aside divider with a number (`t`, the 1 in "T1"), what follows up to the next divider is
theirs, and links to their sections are link elements of ours (tag `k:'l'`, `to` the block id). Archived
is the title's block status `final`. The note holds all of it; `domain/thinkingPages.ts` builds the list,
the signs and the questions from the outline's blocks and links, `domain/thinkingLinks.ts` says where links
and texts go on a page. `actions/thinkingPages.ts` makes a page, moves a comment or paragraph there and
links it, all as one edit (`domain/note/plans/thinking.ts`); a comment's handwriting is erased after it.
`actions/ownElements.ts` `syncLinks` writes a link anew when its section's page or title changed.
On the card, `screens/manuscript/thinking/useThinking.ts` reads the outline in the background once the
Review is done and gives it to the margin signs (`review/ThinkingSigns.tsx`), the panels
(`review/panel/ThinkingLinks.tsx`, `MoveToThinkingPage.tsx`) and `thinking/ThinkingTab.tsx`; its changes
go through the Review's `changeNote` like all others.

**Typing** (technical-design-typing-screen.md) is a sub-screen of the card. `domain/typingStart.ts` says where it
can start, what the screen shows around the text and which open edit it waits for; `domain/typedText.ts`
turns the field's text into paragraphs, where line breaks a textbox had already stay its own.
`domain/note/plans/typing.ts` plans the text, pushes what is below it in the same column and puts the rest on
new pages; `actions/typing.ts` runs it on the note as shown. On the card,
`screens/manuscript/typing/useTyping.ts` holds the open typing and commits it with `commitChange`. Its change
is marked `returned`: when NOTE refuses it, the `failed` event names it and the typing screen opens again
with the words, so "Try again" leaves it out. `typing/TypingScreen.tsx` is drawn around `ui/TypingSheet.tsx`, a
field React doesn't hold the text of, which moves under a window by whole lines (`domain/typingSheet.ts`).
While typing, `utils/typingPace.ts` times now and then how long the screen takes to answer; the problem
report has it as `typing.fast` and `typing.slow`. The screen stays above the keyboard: `ScreenFrame`'s
`aboveKeyboard` keeps the height from `ui/useKeyboardClearance.ts` free at its lower edge.

**Bluetooth keyboard.** Fields for words are `ui/TextField.tsx`. On focus it tells the native module
`HardwareKeys` (`supernote/hardwareKeys.ts`) whether y and z change places in that field (Settings →
Advanced); the module exchanges the key before the field handles it.

**Folder mode:** "Whole folder" on the Import screen binds the chosen file's folder
(`screens/import/FolderSetupScreen.tsx`: which files, ordered or not). The note record then holds
the folder (`LinkedFolder`: path, ordered, files left out, the index as last written).
`actions/folderLink.ts` reads the folder for the setup, its state on the card (new files, files
left out, `index.txt` in sync / to be written / changed in Obsidian) and writes `index.txt`, a
plain `[[name]]` list in the note's order, after the files on Update. New files are added from
the Files tab on a new page after the text's last page, before the aside area (`textImport.ts` `addLinkedFiles`, linking in
`actions/importLinking.ts`). In the outline a file's divider is a block of its own kind: it moves
with its whole file (`outlinePlan.ts` `sectionOf` ranks a divider above `#`, `##`, `###`) and is
never set aside or deleted alone.

**One heading rule** (`domain/headingRule.ts`, technical-design-note-title-takeover.md): the
Outline, our titles (`planTitles`), the write-back (`sourceExport.ts`), the scan and the DOCX export
all ask it whether a textbox is a heading and of which level; the look never decides. First match:
`#`s in the text (`domain/headingText.ts`; the import writes `## Methods` into the textbox); the
block tag's default-heading mark `d` (default level, no `#`s); a record made before headings kept
their `#`s (`sourceBlocks.ts` `legacyHeadingLevel`); a NOTE title over it (`covers`, default
level). Whatever Manuscript writes as a heading has its `#`s: a new level is
`headingText.ts` `withHeadingLevel`; Clean up, the linked file and the Outline's pages give a
heading without `#`s its level's (`writtenHeadingText`), and the mark goes then. The Outline does so
on the pages a plan writes anyway, except where the heading would grow on a page that isn't laid out.
Our title over a heading whose text changes is removed (`domain/note/edit.ts` `withStaleTitles`) and written anew by
the title sync, so NOTE's table of contents doesn't keep the old words.

**NOTE titles of others are taken over** by an Outline apply and by Clean up on every page they
rewrite: `noteTitlesPlan.ts` `planTakeover` lists the titles over textboxes (titles over
handwriting or nothing stay) and the covered textboxes' marked tags; `domain/note/edit.ts` `editOn`
puts the marks and the removals into the edit; `syncTitles` then puts ours on. The
removed titles go into the backup (`OutlineBackupPayload.titles`).

### Import from URL (`actions/urlImport.ts`, `domain/urlImport.ts`, `supernote/httpFetch.ts`)

A sub-screen of the Files tab downloads one text or Markdown file and hands it to the normal
import. `httpFetch.ts` is the only network code (ESLint refuses the network globals elsewhere):
one GET of the typed address after `ensureInternetPermission`, nothing sent beyond the request.
`domain/urlImport.ts` checks the type (text and Markdown in UTF-8 only), names the file (from the
server, the frontmatter title, the first heading or the address) and keeps the last five
addresses; the file is saved as a new `.txt` in the chosen folder (INBOX by default, EXPORT when
the folder can't be written), never over an existing file, and the Import screen opens on it.

### DOCX export (`actions/textboxScan.ts`, `storage/docxExport.ts`)

Reads the note context, scans the textboxes of the current page, the whole note or a page range,
finds headings by the heading rule and sorts the rest (paragraph, comment, meta) by configurable
style rules (`domain/exportConfig.ts`, `domain/exportClassification.ts`; the aside area is left
out), and writes a DOCX file (library
`docx`) to the EXPORT folder through a temporary file. The Export screen scans by itself on open
and 500 ms after the scope, page range or rules change.

## 4. Native measurement (`TextboxMetricsModule.kt`)

`TextboxMetrics` exposes Android `StaticLayout` measurements to JavaScript (`measureTextLayout`,
`measureTextLayoutDetailed`): line count, height, line widths and positions for a text, width,
font size and optional font file. Textbox heights, wrapping and hit testing are much more reliable
with the native layout than with a JavaScript estimate; the calibration against the NOTE app's own
rendering is described in `supernote-host-facts.md` §4. `src/supernote/textboxMetrics.ts` is the
single source of truth for textbox height; its pure half (calibration, fallback estimate, empty
lines) is `src/domain/textboxLayout.ts`. The module measures in the textbox's own font. A font
the plugin can't open in the NOTE app's folder is loaded from a readable copy (`MyStyle/fonts`,
then `MyStyle/Manuscript/fonts`, `src/domain/fontPaths.ts`); `typefaceStatus` in every result
says which font was used. When no copy is found, the measurement remembers the font, and the
marker preview, the textbox actions and the import append a warning to their message
(`resetFontWarnings`/`getFontWarning` in `textboxMetrics.ts`).

## 5. Why it is built this way

- **Preview, backup, then change** keeps the user's text safe even when a heuristic is wrong: the
  user sees the change first, and the backup (when switched on) holds the original text if
  something unexpected happens anyway. Backups are off by default because writing them made every
  change slow while the change flows proved stable.
- **One shared textbox core** (`domain/geometry.ts`, `hitTesting.ts`, `textboxLayout.ts`, the
  pagination, and `supernote/textboxMetrics.ts`) keeps sizing and hit testing consistent across
  splitting, joining, markers and import; a fix in the core fixes every feature.
- **Layers** keep the logic testable: everything in `domain/` runs in Jest without a device, and
  the SDK is reached only through `supernote/`.
- **Native measurement** because the NOTE app renders with Android's text stack; measuring with the
  same stack, plus a small calibration, predicts its wrapping closely.
