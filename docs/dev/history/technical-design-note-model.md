# Technical design: one model of the note, one way to change it

Status: steps 1–7 are built on `feature/note-model` (§17, §18); step 8 is not approved for building. Issue: #124.
Drawings: https://claude.ai/artifact/TnZujKxBVEq3FCyynodYja

Manuscript keeps one model of the open note in memory. Every screen shows the model. Every change
is planned on the model, shown, and then written into the note and the linked text file by one
writer. Every read of the note or a file goes through one reader into the model.

Part A (§1–§3) says what is wanted and what is there today. Part B (§4–§11) is the architecture.
Part C (§12–§16) is how to get there and how to prove that nothing breaks on the way.

---

# Part A: What is wanted, what is there

## 1. Requirements

As agreed with Tilman:

- **R1** After Apply the result shows at once. Note and text file are written in the background.
- **R2** There is one model of all relevant parts of the note. Every change goes through one process
  that updates the model, the note and, where there is one, the linked text file. No action has its
  own way around it.
- **R3** There is one process for reading a note or a file into the model.
- **R4** While Manuscript is in the foreground, nothing else changes the note. So the note is checked
  against the model when the card opens, and not again while it is open. After a write, only the
  pages written are read.
- **R5** Clean up layout works on the model like every other change.
- **R6** Close (and Go to the page) while something is being written shows "Saving…" and closes by
  itself when it is done.
- **R7** A change NOTE refuses is taken back on the screen, so it shows what the note really holds; a
  message says so and offers Try again with the text kept. Later changes that build on it are held back.
- **R8** What each action does stays as it is today, in every case it handles today. §13 is the proof.
- **R9** The linked file follows every change of its text (headings, levels, Clean up, moves to a
  thinking page), as long as "Also update" is on. Its previous version is kept. This is the one wanted
  exception to R8.

The product principles stay: preview first, backup when switched on, the text is never lost.

## 2. Today

### 2.1 Who reads and who writes

`actions/` reads and changes the note in many places, each with its own steps:

| Flow | Files | Writes | Then reads |
|---|---|---|---|
| Heading text and level, moves | `outlineApply`, `pageRewrite` | save, modify, delete, insert, titles, links | whole note ×2–3, all pages checked |
| Clean up layout | `cleanupApply`, `pageRewrite` | same, plus pages added or removed | same |
| Status, first tag of a block | `blockStatus` | save, modify | nothing (the scan is patched by hand) |
| Thinking page, move, link | `thinkingPages`, `pageRewrite`, `ownElements`, `noteEdit` | up to 4 saves, 2 rewrites | whole note ×3–4, all pages checked |
| Apply edits | `markerApply` | save, modify, delete, insert | the pages written, whole note for the files |
| Drop edits, comments, images | `editMarkerDrop`, `noteEdit`, `sidemarkConvert` | save, delete, or the page API | the page |
| Titles and links | `titleSync`, `ownElements` | delete, insert | whole note for the links |
| Import, add files | `textImport`, `importLinking` | pages, textboxes one by one, titles | the card starts over |
| Linked files | `linkedFiles` | the file | whole note before and after |
| Split, Join, Clean, Unwrap (lasso) | `textboxEdits` | the open page | nothing |
| Tagging (lasso) | `sidemarkWrite`, `penEditElements`, `deferredStrokeTag`, `bracketSettle` | the open page | the page, when the card opens |

### 2.2 Several copies of the same truth

- The Outline scan (`manuscriptCache` `outline`): textboxes and links of the whole note.
- The Review's readings per page (`manuscriptCache` `pool`), each with its own copy of the page's text.
- The linked files' segments, from their own scan (`linkedFiles`).
- The export's scan, and the current page read by `fontChoices`, `noteContent`, `problemReport`.

None of them learns from a write. A write forgets them, and each owner reads the note again. That is
the waiting: a heading edit in a note with thinking pages reads the whole note three times
(`links.scan`, `source.scan`, `outline.scan`); a new thinking page made from a paragraph reads it four
times and then checks every page once more, because the page count changed.

### 2.3 Measured

From diagnostic files of 0.4.0 and 0.5.0 test builds; there are none of 0.6.0 yet. Medians differ by
session, so they are given as a range:

| What | Median | Worst |
|---|---|---|
| Elements of one page (`page.getElements`) | 0.1–0.4 s | 6 s |
| Whole note, 7–8 pages (`source.scan`) | 5 s | 9 s |
| Whole note, 14–15 pages | 1–13 s, by session | 28 s |
| Writing a heading or level change (`outline.apply`) | 3–4 s | 110 s, once |
| Applying edits (`review.apply`) | 4–12 s | 25 s |

Whole-note scans can overlap each other and the page checks, which probably explains part of the wide
spread.

### 2.4 Two weak points this design removes

- **Old text goes before new text is there.** `pageRewrite` deletes a moved textbox from its page
  first and inserts it on the new page last. `markerApply` shortens a split paragraph first and
  inserts its second part last. If the insert fails, that text is missing from the note, and backups
  are off by default. Only `thinkingPages` writes the new text first.
- **`scanTextBoxes` asks NOTE twice per page**, `getTitles` and `getElements`, though the page's
  elements hold the titles already (`noteTitlesPlan` reads them from there).

## 3. What stays as it is

The rules that decide *what* a change does are good, pure and tested, and are reused: `outlinePlan`,
`outlineLayout`, `cleanupLayout`, `blockStacking`, `headingRule`, `noteTitlesPlan`, `thinkingLinks`,
`thinkingPages`, `marks/*`, `penEditCaret` (reflow), `sourceExport` (regenerating a file),
`importPlan`, `blockPagination`, `textboxEditPlan`, `strayMarks`. Also kept: the pen-edit index, the
statuses, the source records and the settings with their files. This design changes where the facts
come from and how the result is written.

---

# Part B: The architecture

## 4. The whole picture

```
        NOTE pages                linked text files
            │                            │
            └────────►  Reader  ◄────────┘
                          │  the only way in
                          ▼
   screens ◄──────  Note model  ◄───────────────┐
      │             confirmed + pending         │ shown at once
      │  Change     (what was asked)            │
      └────────►  Planner ──► NoteEdit ──► Preview ──► Apply
                  (pure)     (what will be written)      │
                                                         ▼
                                             Write queue, one at a time
                                                │ 1. note      │ 2. file
                                                ▼              ▼
                                            Note writer    File writer
                                                │
                                                └──► Reader: only the pages written
```

Five parts, each with one job:

| Part | Job | Layer |
|---|---|---|
| **Model** | What the note holds: plain data | `domain/note/` |
| **Reader** | The only code that reads pages and linked files; turns them into model data | `actions/note/`, pure mapping in `domain/note/` |
| **Planner** | Turns a *Change* and the model into a *NoteEdit*; one per kind of change | `domain/note/plans/` |
| **Change process** | Plan, preview, commit, queue, failure: the one entry for every change | `actions/note/`, state machine in `domain/note/` |
| **Writer** | The only code that writes: carries out a NoteEdit on the note, then the file | `actions/note/`, steps in `domain/note/` |

Rules:

1. Screens read only the model (and what is derived from it).
2. Only the Reader calls the reading functions of `supernote/noteElements`.
3. Only the Writer calls the changing ones.
4. A plan is pure: the same model and change give the same NoteEdit. What it needs from the device
   (text heights, the page size, the time) is passed in.
5. What the preview shows, what the screen shows after Apply and what the Writer writes come from the
   same NoteEdit.

ESLint enforces 2 and 3 (§11.3), as it does the layers.

## 5. The model

### 5.1 Shape

```ts
/** domain/note/model.ts: plain values only, no SDK objects. */
type NoteModel = {
  notePath: string;
  pageSize: Size;
  pages: PageModel[];              // the index is the page number
  files: FileModel | null;         // null: no linked files
};

type PageModel = {
  key: string;                     // session key; stays with the page when pages are added or moved
  state: 'unread' | 'cached' | 'checked';
  fingerprint: string | null;      // of the elements as last read; null after a planned change
  blocks: Block[];                 // the textboxes, in reading order
  titles: TitleMark[];             // NOTE titles, ours and others'
  links: LinkMark[];               // links, ours and others'
  other: OtherElement[];           // strokes, shapes, pictures, signs: kind, rect, layer, whose
};

type Block = {
  ref: string;                     // §5.2
  tag: BlockTag | null;            // from userData; userData itself is kept for foreign tags
  userData: string | null;
  text: string;                    // exactly as in the textbox, not trimmed
  rect: Rect;
  style: TextboxStyle;             // size, font, bold, italic, frame, align …
  layer: number;
  num: number | null;              // number at the last read; a hint for the writer, never an identity
};

type FileModel = {
  links: NoteLinks;                // which files, folder, order
  records: Map<string, SourceRecord>;
  disk: Map<string, {fingerprint: string} | 'missing' | 'unreadable'>;
  folder: FolderListing | null;
};
```

`other` keeps only what the rules ask today: what is in the way (`looseHandwriting`), whether a page
holds only text (`placeOnPage`), whether a place is free (`freeSlot`), whether a page is quiet
(`quietPage`). No stroke points: those are read when marks are read (§6.3).

What can be worked out is not stored: the outline, contents, sections, heading levels, thinking pages,
the files' segments and differences, the page's text for the Review, roles for the export. Each is a
pure function of the model (`buildOutline`, `thinkingPages`, `segmentByFile`, `pageText` …), kept per
model version so a screen doesn't compute it twice.

### 5.2 Identity

NOTE gives a textbox no lasting identity: uuids change with every read, numbers with every insert
(`supernote-host-facts.md` §3).

- `ref` is the block tag's id when the textbox has one, else a key the Reader gives for the session.
- A textbox gets a tag only when it needs one, as today (a status, a link, a linked file).
- A copied textbox keeps its tag, so an id can be in a note twice. The first in reading order keeps
  the id as `ref`, a copy gets a session key. (Today two blocks then share one outline key.)
- When a page is read again, `reconcile(before, read)` gives each textbox its old `ref`: first by tag,
  then by text and place, then by text alone, then by number and place. What is left over is new. A
  textbox without tag that can't be matched simply becomes a new block; nothing is written because of a
  match alone (§8.3).

### 5.3 Confirmed and pending

The store holds two things, and the screens see a third:

```
confirmed   what the note held when it was last read or written
pending     NoteEdits applied by the user, not written yet, in order
shown       = pending applied to confirmed, one after the other
```

- **Apply** adds the edit to `pending`: `shown` changes at once (R1).
- **Written**: the edit moves from `pending` into `confirmed`, corrected by reading its pages.
  `shown` stays the same, so the screen doesn't flicker.
- **Refused**: the edit leaves `pending`, its pages are read into `confirmed`. `shown` is again exactly
  what the note holds (R7). No "undo" code is needed.

`applyEdit(model, edit)` is one pure function for all kinds of change. The same function gives the
preview, the screen after Apply and the expected result of a write.

### 5.4 Owner and lifetime

`actions/note/noteStore.ts` holds one entry per note path in plugin memory, like `manuscriptCache`
today, which it replaces. It lives as long as the plugin's JS runs and is never written to disk:
the note is the truth. Screens subscribe through one hook, `useNoteModel(selector)`, and refresh only
when what they selected changed.

## 6. Reading

### 6.1 One reader

```ts
/** actions/note/noteReader.ts */
openNote(): Promise<void>                      // the card opens
ensureChecked(pages: number[]): Promise<void>  // before a plan uses them
readWritten(pages: number[]): Promise<void>    // after a write or a failure
readMarks(page: number): Promise<PageMarks>    // the Review's analysis of one page
readFiles(): Promise<void>                     // records, files on disk, folder
readTextFile(path): Promise<ParsedSource>      // a file to import
```

Every page read is one `getElements`, mapped by the pure `pageFrom(elements)` into a `PageModel` with
its fingerprint. The same elements serve the marks analysis when the page needs it, so a page is never
asked for twice. SDK elements are given back at once and never stored.

### 6.2 When something is read

| When | What is read |
|---|---|
| The card opens, note known | Page count, then every page once, the current one first; unchanged ones (same fingerprint) keep everything. The model shows meanwhile. |
| The card opens, note not known | The current page first, then the others in the background |
| The page count changed | The same check; pages are found again by their fingerprint, as today |
| A plan needs a page not checked yet | That page goes to the front of the queue; Apply waits for it |
| A NoteEdit was written | Its pages |
| A write failed | Its pages, and the page count |
| Tagging wrote on a page with the card closed | The page counts as not checked (it is checked on opening anyway) |
| Settings → Refresh | Everything |
| Otherwise while the card is open | Nothing (R4) |

"Checked" is per page and holds until the card closes. A change is only planned on checked pages, so
what the preview promises rests on what the note holds. A page is checked in about 0.1 s, so this is
seldom noticed.

### 6.3 Marks

What the Review finds on a page (`EditMarkerPreview`) is derived from the page's elements, its strokes,
the pen-edit index and the calibration. It stays as it is and is kept with the page, keyed by the
fingerprint, in the pool that exists today. Three things change:

- It is read from the Reader's elements.
- The page's text is taken from the model instead of a copy inside the preview.
- After an edit on a page, the Review shows the page's text from the model at once; its marks are read
  again when the edit is written. Until then the page's own marks can't be changed or applied, and
  the page says so in the status line. Other pages can be worked on.

### 6.4 Linked files

`readFiles` reads the records, the files' fingerprints on disk and the folder when the card opens. The
differences between note and file come from the model and the records (`regenerateSource`), so they are
known after every change without reading the note. The file itself is read again right before it is
written, as today: it can change outside at any time (sync), unlike the note.

## 7. Changing

### 7.1 Change and NoteEdit

A **Change** says what the user asked for. A **NoteEdit** says what will be different in the note.

```ts
type Change =
  | {kind: 'outline'; plan: PlannedChange[]}              // heading text, level, move, set aside, delete
  | {kind: 'cleanup'; scope: CleanupScope}
  | {kind: 'status'; block: string; status: BlockStatus}
  | {kind: 'thinkingPage'; source: MoveSource | null; target: string | null; home: string | null}
  | {kind: 'thinkingLink'; page: string; to: string}
  | {kind: 'marks'; plans: EditMarkerApplyPlan[]}         // Apply page, Apply all
  | {kind: 'drop'; page: string; items: DropItem[]; eraseHandwriting: boolean}
  | {kind: 'import'; files: ParsedSource[]; settings; place}
  | {kind: 'titles'}                                      // Restore titles
  | {kind: 'lassoText'; action: TextboxActionKind; blocks: string[]};

/** domain/note/edit.ts: the one language between planners, model, preview and writer. */
type NoteEdit = {
  id: string;
  change: Change;                  // kept, so Try again can plan it anew
  pages: {add: {at: number; keys: string[]}[]; remove: string[]};
  texts: {
    add: {page: string; block: Block}[];
    update: {ref: string; from: Block; to: Block}[];
    remove: {ref: string; from: Block}[];
  };
  strokes: {page: string; remove: ElementRef[]}[];        // marks and applied handwriting
  own: {titles: TitleEdit[]; links: LinkEdit[]};          // §7.3
  after: {penEdits?: {applied: string[]; dropped: string[]}; status?: [string, BlockStatus]};
  needs: {pages: string[]; files: string[]};              // pages it touches, files it changes
  lane: 'file' | 'openPage';                              // §8.5
  summary: string;                                        // "2 headings renamed on 1 page"
};
```

`from` holds the block as the plan saw it. A NoteEdit therefore carries its own check (§8.3) and every
old text (backup, message, Try again).

### 7.2 One entry

```ts
/** actions/note/changeNote.ts */
planChange(change): Promise<{edit: NoteEdit; blockers: Blocker[]; preview: Preview}>
commit(edit): void        // shown at once, queued
retry(failed): Promise<…> // plans the same Change on the note as it is now
whenWritten(): Promise<void>
```

`planChange` waits for `ensureChecked(pages)`, measures what the planner asks for, and runs the planner
of the Change's kind. The planners are today's logic with a new end: they return a NoteEdit instead of
calling NOTE.

| Planner | From today's |
|---|---|
| `outline` | `plannedOrder`, `checkRebuild`, the edits in `applyOutlinePlan` |
| `cleanup` | `checkCleanup`, the edits in `applyCleanup` |
| `thinking` | `movedText`, `titleInsert`, `placeOnPage`, `linkSlots` |
| `marks` | `preparePage`, `writePage` (reflow, splits, new paragraphs), `penEditElementNums` |
| `drop` | `dropFromPage` |
| `import` | `buildImportPlan`, `linkImport` |
| `lassoText` | `buildActionPreview`, `buildStackedInserts`, `buildJoinInsert` |

Blockers come from the model too: edits waiting and unread pages (Review), handwriting in the way
(`other`). "Checking the pages…" after each tap goes away, because no page has to be read for it.

### 7.3 Titles and links belong to the edit

After a planner, one shared step completes every edit: `withOwnElements(model, edit)`. It applies the
edit to the model, asks `planTitles` and `planLinks` (both pure, both exist) what titles and links the
result should have, and adds the difference to the edit. So every change keeps titles and links right
without anybody thinking of it, and without a scan. A title of another that is taken over
(`planTakeover`) is part of it as well.

### 7.4 Sequence

1. The screen makes a Change and calls `planChange`.
2. The preview shows the edit (for a heading, the panel's line and Apply, as today).
3. Apply calls `commit`. The model changes, every screen that shows it follows.
4. The queue writes it (§8), then the file (§9), then the page is confirmed.
5. The status line says what is going on: "Saving…" while writing, the result message when done. The
   message is the one of today; the backup file's name is in it when one was written.

## 8. Writing the note

### 8.1 One queue

One queue for the whole plugin, one edit at a time, in the order of Apply. While it runs it holds the
two locks that exist: the page-write gate (page reads wait) and the host-work queue (recognition and
later stroke tagging wait). Both are folded into the queue in the last step (§12, step 8), so there is one
lock instead of three.

An edit may be planned while another is being written: it is planned on `shown`, and written when its
turn comes.

### 8.2 The order of a write

The steps are worked out by a pure function, `writeSteps(edit, pagesRead)`, and carried out by
`noteWriter`. The order is the same for every edit:

1. **Save** the note once, when the queue starts, so the file holds what NOTE shows.
2. **Read** the pages the edit touches and **check** them (§8.3). Nothing has been changed so far.
3. **Backup** when switched on, built from `from` and the pages read.
4. **Add pages.**
5. **Add the new textboxes**, on every page.
6. Read the pages that got new textboxes again (numbers changed).
7. **Change** textboxes in place, then **remove** textboxes and strokes.
8. **Titles and links**: remove the wrong ones, read the numbers, add the new ones.
9. **Remove empty pages.**
10. **Follow-up** outside the page: pen edits marked applied or dropped, the block's status.
11. **Read** the pages written into the model.
12. **Save** the note when the queue is empty.

New text always comes before old text goes (5 before 7). That is the guarantee of §8.4, and the one
deliberate change against today's order (§2.4).

Steps that have nothing to do are left out. A heading that keeps its height is 1, 2, 7, 8, 11.

### 8.3 The check before a write

Each block to change or remove is looked up on the page just read, by `from`: number and text, else
tag, text and place. It must be found exactly once with the text the plan saw. If not, nothing is
written and the edit fails as "changed since it was read", as `findBlocksAgain` and `preparePage` do
today. The model is never trusted over the note.

### 8.4 When a call fails

- **Before step 5**: the note is unchanged.
- **In step 5**: the textboxes this edit added are removed again. The old text is untouched.
- **In step 7**: new and old text may both be there. Nothing more is removed. The message says that a
  text is on the note twice and where.
- **From step 8 on**: the text is right; titles or links are missing. That is a note in the message,
  not a failure, as today ("Restore titles in Settings tries again").

In every case the pages are read again and the model follows the note (§5.3). A call that NOTE refuses
with a known passing error (busy, 105) is tried once more first, but only when it changed nothing.

At no point is a text gone from both its old and its new place. This is tested for every kind of edit
and every call (§13.3).

Edits waiting behind a failed one: those that share a page with it, build on a block it changed, or
come after pages it added or removed are taken back too and listed in the message; the others go on.
**Try again** plans the Change anew on the note as it is and shows the preview again when the result
differs from the first.

### 8.5 Two ways into NOTE

NOTE has a file API and an open-page API. Both stay, chosen by the edit's `lane`:

- `file`: everything from the card. As today.
- `openPage`: Split, Join, Clean and Unwrap from the lasso, which work on the page the user is
  looking at. As today, but with the new textboxes put in before the old ones go, and the page read
  afterwards.

### 8.6 Tagging

Tagging handwriting with the card closed keeps its own steps: number first, strokes later, no timers.
Its order and speed were worked out on the device, and it works on strokes the model doesn't hold. It
is the one exception from "one writer", and it is a named one:

- It runs under the same queue lock.
- When it is done it tells the store, and the page counts as not checked.
- Signs changed from the card (Select mark, comment ↔ image, Insert right here) use the same functions
  and go through the queue.

### 8.7 Closing

- `Close`, `Go to the page ›` and a link that leaves the card call `whenWritten()`. When something is
  waiting, the card shows "Saving…" and closes by itself. When nothing is waiting it closes at once.
- Why: pen strokes written while the plugin changes the note are dropped by NOTE's reload
  (`supernote-host-facts.md` §3).
- If it takes longer than 20 s, the card offers **Close anyway** with that warning, so a call NOTE never
  answers can't lock the user in.
- If the card is hidden in another way (the device sleeps, NOTE closes the plugin), the queue goes on:
  it runs on NOTE's answers, not on timers. If the plugin is ended in the middle, the last change may
  be missing or a text may be there twice. No text is lost, and the next opening shows what is there.

## 9. Writing the linked file

- When the queue has no more note edits, the File writer runs once for all files the edits changed.
  Three headings in a row give one file write.
- The text comes from `confirmed`, never from `shown`: a file never holds a text the note doesn't.
- The rules stay: a file changed outside is not overwritten; the original and the previous version are
  kept; the record is updated; `index.txt` follows for an ordered folder; protected blocks and
  textboxes under another file's title are asked about first. The question waits; the note is already
  written.
- **One rule for every change** (R9, new): with "Also update" on, the file follows every change of
  its text. Today only Apply in the Review writes it; after a heading change the card just offers
  Update.
- "Also update" off, or a file that can't be written: the Files tab shows the difference, and Update
  writes it, as today.

## 10. Every action on the new way

| Action | Change | Note | File | Differs from today |
|---|---|---|---|---|
| Edit a heading, change a level | `outline` | yes | yes | shown at once; the file follows (R9) |
| Move, set aside, delete a paragraph (no screen yet, #86) | `outline` | yes | yes | same |
| Clean up layout | `cleanup` | yes | yes | preview from the model |
| Status of a paragraph | `status` | only the first tag | no | shown at once |
| Archive a thinking page | `status` | only the first tag | no | shown at once |
| New thinking page | `thinkingPage` | yes | when text leaves the file | one write instead of up to four |
| Move a comment or paragraph there | `thinkingPage` | yes | same | same |
| Link a section | `thinkingLink` | yes | no | one write |
| Apply edits of a page or all | `marks` | yes | yes | new text first |
| Drop edits, comments, images | `drop` | yes | no | none |
| Here, Ignore, corrections, nudges | none: they are kept in the plugin | no | no | none |
| Select mark, convert a sign, Insert right here | tagging (§8.6), queued | signs | no | none |
| Import, add files, Import from URL | `import` | yes | records, index | the model is filled from the import |
| Restore titles | `titles` | yes | no | no scan |
| Update, Save as copy, Save to EXPORT | none: File writer | no | yes | no scan |
| Unlink, leave out, order | none: `FileModel` | no | index | none |
| Export DOCX | none: reads the model | no | EXPORT | no scan |
| Split, Join, Clean, Unwrap | `lassoText`, open page | yes | on the next opening | new text first |
| Tag, comment, image, brackets | tagging | signs | no | none |
| Cheat sheet | queued, as it is | picture | no | none |

## 11. Code

### 11.1 New

```
src/domain/note/
  model.ts          types, lookups
  pageFrom.ts       elements → PageModel, fingerprint
  reconcile.ts      keeps refs over a read
  edit.ts           Change, NoteEdit
  applyEdit.ts      model + edit → model
  ownElements.ts    withOwnElements
  writeSteps.ts     edit + pages read → steps
  store.ts          confirmed, pending, shown: the state machine
  derive.ts         outline, page text, files' segments … per model version
  plans/            outline, cleanup, thinking, marks, drop, importFiles, lassoText, titles
src/actions/note/
  noteStore.ts      the store with its subscribers
  noteReader.ts     §6
  changeNote.ts     §7.2
  writeQueue.ts     §8.1
  noteWriter.ts     §8.2
  fileWriter.ts     §9 (from linkedFiles)
src/screens/useNoteModel.ts
```

### 11.2 Gone at the end

`manuscriptCache` (its pool moves to the store), `textboxScan`, `pageRewrite`, `rewriteCheck` (its rule
`looseHandwriting` moves to `domain/note`), `titleSync` and `ownElements` in `actions/`, `noteContent`,
the applying halves of `outlineApply`, `cleanupApply`, `markerApply`, `editMarkerDrop`,
`thinkingPages`; the reading and rescanning in `useOutline`, `useThinking`, `useLinkedFiles`,
`useReviewWrites` (`changeNote`, `storeAndReread`, `afterApply`) and `usePageChecks` (its order of
pages moves to the Reader). `getTitles` is no longer called.

### 11.3 Locks in ESLint

- The reading functions of `noteElements` may be imported only by `noteReader`, `noteWriter`, the
  tagging files and the diagnostics report.
- The changing functions (`noteElements`, `noteTextInsertion`, `noteTitles`, `noteLinkElements`,
  `penEditElements`) only by `noteWriter` and the tagging files.

The lists shrink with every step of §12. At the end a new feature can't go around the process by
accident.

---

# Part C: Getting there

## 12. Steps

Each step works by itself, passes `npm run check`, gets its device test, and removes the code it
replaces in the same change. No switch back to the old way: the way back is the build before.

It is part of 0.6.0, built on a branch of its own, `feature/note-model`, started from
`release/0.6.0`. Fixes for 0.6.0 go to `release/0.6.0` and are merged into the feature branch often.
The feature branch goes back in one merge commit, after its device tests, so one revert takes it out
again. No file the plugin keeps (settings, statuses, pen edits, source records) changes its format, so
a build of `release/0.6.0` can be installed again at any time.

| Step | Content | What the user notices |
|---|---|---|
| **1 Safety net** | The fake NOTE and the recordings of today's behaviour (§13.1, §13.2); timings for each part of a write; the 0.6.0 numbers | nothing |
| **2 Model and Reader** | Model, `pageFrom`, `reconcile`, store, Reader. Outline, contents, thinking pages, files, export, fonts read the model. Today's writers stay and tell the store which pages they wrote | no more reading of the whole note after a change: most of the waiting |
| **3 Headings, levels, Clean up, status, titles** | NoteEdit, `applyEdit`, `withOwnElements`, Writer, `changeNote`; `pageRewrite` goes | faster writes, no "Checking the pages…" |
| **4 Thinking pages** | One edit per action | one write instead of up to four |
| **5 Review: Apply and Drop** | Planners `marks` and `drop` | new text first |
| **6 Files and import** | File writer from the model, planner `import` | no reading before and after a file write |
| **7 Show first, write behind** | `pending`, the queue in the background, Saving… on Close, failure and Try again | every change shows at once |
| **8 Lasso and locks** | Split, Join, Clean, Unwrap; one lock; ESLint lists final; docs | nothing |

Why this order:

- Step 2 brings the largest gain for the least risk: nothing about writing changes.
- Until step 7 the card waits for the write as it does today. Every planner and the Writer are in use
  and tested on the device before the screen runs ahead of the note.
- Step 7 comes after all writers of the card are converted, so there is never a time when the queue and
  an old writer run side by side.

During steps 3–6 an old flow and a new one can be in the same build, but not at the same time: the
card's `busy` flag allows one write, as today.

**Expected page reads** after a change, in a note of 15 pages with a thinking page. Counted from the
code and from §8.2, not measured:

| | Today | After step 4 |
|---|---|---|
| Edit a heading | about 65 | 3–4 |
| New thinking page from a paragraph | about 85 | 6–8 |

## 13. Proof that everything still works

### 13.1 A fake NOTE

`__tests__/note/fakeNote.ts`: a note in memory behind the functions of `supernote/`. The tests of
`thinkingPages` have a small one already; it grows into the shared one. It behaves as the host facts
say: new uuids on every read, renumbering on insert, page numbers that shift, a title's and a link's own
frame, `userData` kept on copies, `saveCurrentNote` with `result: false`. It can refuse the n-th call,
accept a call and change nothing, or never answer. A fake file system does the same for linked files.

### 13.2 Recordings of today

Before anything is changed, today's code runs on the fake for every row of §10, on a set of written
example notes, and the result is stored: every page's textboxes (text, place, style, tag), titles,
links, strokes left, page count, the linked files, records, statuses, pen-edit states, the message.
Uuids, numbers and times are left out. Each new planner and the Writer must give the same result. The
example notes cover:

- headings with and without `#`s, under NOTE titles of the user, at each level, that grow past their
  page or shrink;
- linked files: one, several, ordered folder, cut paragraphs, protected blocks, textboxes under
  another file's title, a file changed outside;
- a set-aside area: with divider, from before the divider, thinking pages with one and several pages;
- handwriting: none, small stray marks, in the way, tagged text, comments, images, copies of tags;
- textboxes without tag, with a tag twice, with equal texts, empty ones, on other layers;
- one page, many pages, empty pages.

The existing tests in `__tests__/actions/` and `__tests__/domain/` stay and move with their code.

Differences that are wanted are written down in the test with their reason. There are three: the order
of a write (§8.2), the file after a heading change (R9), fewer saves.

### 13.3 Rules that always hold

Checked for every example and every kind of edit:

1. **Model = note.** `applyEdit(model, edit)` equals what the Reader finds after the write.
2. **No text lost.** With NOTE refusing the 1st, 2nd, … n-th call, every text is on the note
   afterwards, at its old or its new place, unless the user deleted it.
3. **Screen = note after a failure.** `shown` equals the note once the queue is empty.
4. **Order doesn't matter to the result.** Three edits applied quickly one after the other give the
   same note as each one written before the next.
5. **A read changes nothing.** Reading an unchanged note again gives the same model, with the same
   `ref`s.

### 13.4 On the device

- Every write ends with reading its pages (§8.2, 11). A difference between the expected and the real
  page is taken from the note and counted. **Write Diagnostic Data** lists these differences by kind,
  without text, so a wrong assumption about NOTE shows up in Tilman's normal use.
- The timings name each part of a write: `write.save`, `write.check`, `write.add`, `write.change`,
  `write.own`, `write.confirm`, `file.write`, and `change.shown` from the tap to the screen.
- Each step has its device test in #124: the actions of that step from §10, each on a copy of a note,
  with the result looked at in NOTE itself, then the same after closing and opening the note.
- Before step 7 is accepted: Close right after Apply and write with the pen at once; put the device
  to sleep while saving; five heading changes in a row; Apply on a page while another is written.

### 13.5 UI tests

For the flows whose behaviour changes: heading (Apply shows the new text before the write ends), Close
while saving, a refused write (the old text is back, Try again), Apply in the Review followed by the
next page.

## 14. Quality (`QUALITY-STANDARDS.md` §9)

- **Agreed first**: this document waits for Tilman's go; each step is started only after it.
- **Reuse**: the planners reuse today's pure rules (§3); one writer replaces six; no second copy of the
  note's text.
- **UI**: no new elements. "Saving…", Try again and Close anyway use `ScreenFrame`'s status line and
  `TextLink`.
- **Layers and size**: pure parts in `domain/note/`, no file above 1,000 lines; each step removes what it
  replaces.
- **State**: the store is the owner; lifetime §5.4; keys §5.2.
- **Side effects**: the file after heading changes (R9); the write order; memory: plain values without
  stroke points, less than today's scan plus readings.
- **Failures**: §8.4, §8.7.
- **Tests**: §13.
- **Principles**: preview, backup and "never lost" are in the one process and no longer in each action.
- **Host calls**: §6.2, §12.

## 15. Risks

| Risk | Answer |
|---|---|
| A change of this size breaks something that works | Recordings before the first change (§13.2), small steps, each with a device test |
| The model says something the note doesn't | Checked on opening, checked before each write, read after each write; differences are counted |
| New textboxes before old ones: NOTE behaves differently in that order | First thing tested on the device in step 3; `thinkingPages` works in that order today |
| `getElements` lists fewer titles than `getTitles` | Step 1 compares both on real notes before `getTitles` goes |
| The rest of 0.6.0 has to wait for it, or a step goes wrong | Built on its own branch (§12); 0.6.0 can be released without it |

## 16. Open points

- **D3** (to find out on the device, step 3) Is the save at the end of the queue needed after writes
  through the file API, or does the next save by NOTE do? Until known, it stays.
- **D4** (to find out, step 1) What a save and an insert cost by themselves on the A5 X.

## 17. As built: steps 1–3

**Step 1.** `__tests__/note/`: `fakeNote.ts` stands in for the SDK and the file system, `exampleNotes.ts` holds the
notes, `recordings.test.ts` 45 actions recorded from the code before the model.

**Step 2.** `domain/note/model.ts` and `scan.ts`, `actions/note/noteStore.ts` and `noteReader.ts`.
`supernote/noteWrites.ts` is new to the design: every changing SDK call announces its page, so writers
not yet converted need no change. The Outline parts of `manuscriptCache.ts` are gone.

**Step 3.** `domain/note/edit.ts`, `domain/note/plans/`, `actions/note/noteWriter.ts` and `planContext.ts`.
`pageRewrite.ts`, `rewriteCheck.ts`, `outlineApply.ts` and `cleanupApply.ts` are gone.

Other than designed:

- **Thinking pages (step 4) came along.** They used `pageRewrite.ts`, and keeping it for them alone would
  have left two writers. A comment's handwriting is still erased by the Review's own code, after the edit.
- **`changeNote` is not one entry yet.** The screens call `outlineChange.ts`, `blockStatus.ts` and
  `thinkingPages.ts`, which each plan an edit and hand it to the writer. Restore titles and the import's
  titles use `ownElements.ts` directly.
- **R9** is `useLinkedFiles.ts` `follow`: every change of the text by the card ends there. "Also update" also
  shows when a heading, level or Clean up is planned. A change during a file write is followed after it.
- **Taking back.** When a step fails before old text was touched, added textboxes and pages are removed and
  the note is as before. After that point nothing is undone; the message says that some text may be there
  twice, and the outline is read again.
- **Reads don't wait for a running write**; the card's `busy` flag keeps them apart, as before. The queue in the
  background, `pending` and session references belong to step 7.
- **The differences between plan and note** are the timing event `write.differs`, next to `write.save`, `write.check`,
  `write.add`, `write.change`, `write.own`, `write.confirm`. `titlesAgree` per page in the diagnostic data
  compares `getTitles` with the title elements (§15).

Recordings that changed on purpose: three on a note with copied textboxes. A copy keeps its tag, so two
blocks had the same key, and a move, delete or Clean up took one for the other: text was removed or doubled
(#125). `buildOutline` now gives a key by tag only to the first.

Kept as it was, and recorded: a textbox on another layer than the main one makes Clean up refuse with
"changed since the outline was read".

Proof: 16 actions run with NOTE refusing, and then ignoring, each changing call in turn
(`noteWriter.test.ts`): no text is lost, a refused change leaves the note as it was, and the model equals
the note. Not covered: a call that never answers, two failures in one write.

Not built from §13.2: recordings of Apply, Drop, the import and the lasso actions; they come with
steps 5, 6 and 8.

## 18. As built: steps 5–7

**The check before Apply.** Once the whole note is held, a check plans on it and reads only the pages the
change touches. The first build waited there for the reading of the whole note and began again with every page
read behind it (median 10 s on a note of 31 pages). Each call into NOTE has its own timing (`sdk.*`).

**Step 5.** `domain/note/plans/marks.ts`; `markerApply.ts` and `editMarkerDrop.ts` only plan and
follow up. **Step 6.** The import is an edit (`plans/import.ts`), linked files are written from the note in memory.
Recordings of Apply, Drop and the import were made from the code before (§13.2). **Step 7.** `actions/note/changeNote.ts`,
`domain/note/follow.ts`, `review/useSaving.ts`, `useClosing.ts`.

Other than designed:

- **A failure takes back all later changes**, not only those that build on it: they were planned on text that
  isn't there. The message says how many. Try again makes them all again.
- **A change that waited is planned again** on the written note at its turn. What was shown is the promise,
  the plan on the real note decides.
- **Edits that insert or remove pages** (Clean up, a new page inside the text) hold the Review until they are written,
  and the card's pages are opened anew. Pages added at the end show at once.
- **The import, Restore titles and stored signs** run in order with the other writes but are not shown ahead.
- **A page being written** shows its remaining signs, but they can't be changed until the page is read again:
  their places in the text are only known then. The paragraph panel stays usable.
- **A page can show a write late.** The page open in NOTE was read without its new textbox right after the
  insert; the change was reported as refused, and Try again put the text there twice. A page that reads as before a
  write is read again after short pauses (`noteReader.ts`), the writer waits until a page shows what it should
  (`pageWhen.ts`), and saves once when that doesn't help. A text that still doesn't show is reported without Try again.
- **When NOTE is busy** (its own save), a write is tried once more before it counts as refused.
- **Several textboxes of a page** go to NOTE in one call.
- **Our NOTE titles** aren't in the shown note; they follow with the write.
- **One save per edit** stays (D3 is open).

Recordings that changed on purpose: a title of ours follows when Apply changes its heading's words; Apply
puts new text on the page before the old goes; a refused import is taken back.

Proof, besides the recordings: `changeNote.test.ts` (nine sequences made quickly give the same note as one by one; every
step of a sequence refused and ignored; Try again; busy; order) and `card.test.tsx` (the whole card: a heading, a refused
change, Close, the linked file, a new thinking page, Clean up, Apply and Drop). Only on the device: sleep while saving,
writing with the pen right after Close, a call that never answers.
