# Technical design: drawn numbers, index at the end, clean-up

Calm tagging, increment 4. Builds on `technical-design-pen-up-record.md` (§9–§11: Number first,
loss counter, timing tests). Branch `feature/calm-tagging`.

## 1. What the timing tests showed (device run 2026-12-06, 15 tags)

- NOTE is not busy after the lasso. What looked like it was the plugin's own **index write**
  (1.5–2 s; 3.3–3.8 s when it ran alongside the insert): while it runs, the plugin's file calls and
  its calls to NOTE wait behind it. With the index written after the insert (test e) the save
  before the insert took 0.2–0.37 s instead of ~1.3 s and the number was on the page after
  3.6–4.2 s instead of 4.6–5.0 s.
- The insert itself takes ~2 s even when nothing else runs. Split (test f): the two rings
  0.6–1.1 s, the two number text boxes 1.9–2.7 s. The text boxes are the expensive part.
- Without the save before the insert (test d) NOTE twice didn't draw the numbers until a refresh;
  in the split insert it often didn't draw them. The save before the insert stays.
- Strokes are lost in two known windows: while the lasso is read (never registered) and during
  insert + the save after it (dropped on NOTE's reload). A shorter insert is a shorter window.

Goal of this increment: the number on the page ~2.5–3 s after the tap, the loss window about
halved, and the experimental scaffolding reduced to what stays in the product.

## 2. The index: kept in memory, written at the end

### 2.1 Today

`storage/penEditStore.ts`: every change (`changePenEditIndex`) runs on the store's queue: `exists`
+ `stat` of the file (a fresh-read check), the change, then `mkdir`, `writeFile` (temporary file),
`exists`, `unlink`, `moveFile`, `stat`: **8 file calls**, each through the bridge, and the whole
index as JSON with one-space indentation (every entry with all its stroke rects). A tag writes
it up to three times (the tag, the later stroke tagging, the recognised text), the page sync more.
Between `unlink` and `moveFile` there is no index file at all.

### 2.2 New: working copy in memory, file as its persistence

The index the plugin works with is the copy in memory (`cachedIndex` already serves every read). The
file is what survives a restart of the plugin (NOTE stops and restarts it often) and a crash.

- `changePenEditIndex(change)` applies the change to the copy at once and returns. The file is
  written by a **flush**, not by the change.
- **When the flush runs:** never while a tag holds the host work (`hostWorkHeld()`); otherwise
  ~300 ms after the last change (changes in a row become one write). A tag's own changes are
  flushed after its insert and save, before the later stroke tagging. Readers never wait for a
  flush.
- **What a flush writes:** compact JSON (no indentation); `writeFile` of the temporary file and
  `moveFile` onto the index, which replaces it in one step (rename; no `unlink`, so the moment
  without an index file goes away; where a rename can't replace a file, the old unlink + move);
  then one `stat` for the copy's stamp. `mkdir` once per JS context. **4 file calls instead of 8**
  (`stat`, `writeFile`, `moveFile`, `stat`).
- **Also on every life event** of the plugin (shown, hidden, stopped) when no tag runs
  (`startIndexFlushOnLife`), since NOTE may end the plugin right after.
- **Changed by someone else** (a restored backup; another plugin context): before a flush, `stat`
  compares the file with the stamp of our last read or write. When it differs, the file is read
  again and the changes made since the last flush are applied to it again (they are kept as the
  change functions until flushed), then written.
- **Target:** a flush under 300 ms (logged with its time and size), never on a tag's critical
  path.

### 2.3 The gap between the insert and the flush

A number is on the page before its entry is in the file. If the plugin is stopped or NOTE crashes
in those few seconds, the restarted plugin would find a sign without an entry.

- **Pending entries:** a tag writes its new entry to a small file `pen-edits/pending.json` (just
  this entry, a few KB, one `writeFile`) **during the redraw wait after the lasso** (the 0.9 s
  `settleAfterLasso`, which is a pure wait today), so it costs no time on the critical path.
- After a flush that contains it, the entry is removed from `pending.json` (the file is deleted
  when empty).
- Loading the index: when `pending.json` exists, its entries that are missing from the index are
  added (state as written; the page sync then checks them against their signs as with any entry),
  and the index is flushed.
- If the insert fails, the entry is taken back from memory and from `pending.json`, as today.

### 2.4 What changes for the callers

Nothing in their code: `changePenEditIndex`, `readPenEditIndex` and `peekPenEditIndex` keep their
signatures. `changePenEditIndex` resolves when the change is in memory. A new `flushPenEditIndex()` writes
at once (nothing has to wait for it: every reader reads memory), and `penEditIndexSnapshot()`
gives the diagnostic (`calmTagging.index`: flushes, average and longest ms, bytes, failures,
re-reads after outside changes, pending entries written and recovered).

The Number first path: `prepareSignsFirst` runs during the redraw wait (awaits the stored
handwriting, builds the entry, writes `pending.json`, step `pending.written`); `writeSignsFirst`
puts the entry into memory (`index.memory`), inserts and saves; the flush follows once the tag
has released the host work. The timing test "index after insert" is gone with it.

## 3. Drawn numbers

### 3.1 Form

Every number, "?" and the comment's "C" become **geometry polylines** like the rings (`GEO_polygon`,
the same pen, the same `insertPageElements` call, `userData` with the roles `snippetnum` /
`marknum` as today), instead of text boxes.

- **Glyphs** (`domain/digitGlyphs.ts`, pure, Jest-tested): 0–9, "?" and "C" as paths in a unit box
  (width 0.6, height 1), each **one stroke**: 4 in the open German form (down the left arm,
  across, then the stem from the top down), 5 (top bar from right to left, down, the belly), 7
  without a bar, 1 with a flag, 8 as one loop-through-loop path; "?" is the one sign with two lines
  (hook and dot). A two-digit number is two glyphs side by side.
- **Open lines from a polygon:** a polygon is closed. Each glyph's path is drawn out and back (the
  points, then the same points reversed without the last), so the closing line runs over the path
  itself and NOTE shows an open line. Whether NOTE draws such a polygon cleanly (no fill, no
  simplification) is the one thing to check on the device first (§5).
- **Layout** (`glyphPolygons(text, box, maxHeight)`): centred in the ring (or the bubble's body,
  or the user's loop at a mark: `TagNumber.box`), half the box's height, at most 20 px beside the
  handwriting and 16 px at a mark, points rounded to whole pixels.
- **One element per glyph.** A ring and its digit can't be one element without a visible line
  joining them. Ring and glyphs go in with one insert call anyway: a tag inserts 2 rings + 2–4
  glyphs instead of 2 rings + 2 text boxes.

### 3.2 Why geometry, not pen strokes

- Insert with `userData` is proven for geometry (the rings).
- The pen-up record, the look-back and the mark candidates already treat geometry as "other",
  never as handwriting; NOTE's own handwriting recognition and search don't read geometry. Drawn
  pen strokes would show up in all of those.

### 3.3 Changing a number later

`setSnippetNumber` (a text waiting for its mark gets one, "?" becomes a number):

- old notes, text-box number: modify the text as today;
- drawn number: one read of the page finds the sign's glyphs by `userData`; delete them, insert
  the new glyphs (inserting renumbers, so delete first, as in `replaceSnippetSign`), save.

`replaceSnippetSign` already deletes every element of the sign's roles, any type.

### 3.4 What stays for old notes

Text-box numbers on existing pages stay readable and changeable: the `userData` filter and
`looksLikePenEditNumber` in text editing, export and backups remain. New tags simply no longer
create text boxes, which removes a whole class of "is this text box ours?" cases.

### 3.5 Switch

Settings → Diagnostics → Calm tagging: **Numbers as drawn lines** (on by default). Off: text boxes as
today. Kept for one release as the fallback if a NOTE version draws the polylines badly.

## 4. Clean-up towards the product

### 4.1 Removed (answered or replaced)

| What | Why |
|---|---|
| Timing tests (busy probe, insert delay, no save before, index after insert, split insert), `supernote/hostBusyProbe.ts`, `insertInParts` | Answered (§1). The index-after-insert result becomes the normal order. |
| Switch "Number first" and the old order for Insertion/Replacement | Number first is the order. The old order stays only where it is still used (Comment or Image, Select mark). |
| Ink test "Save right before a tag's insert" (`diagnostics.saveBeforeInsert`) | The save before the insert is part of Number first. |
| The ink probe: runs W0–W6, R1, R2, pen timeline, pen-up buffer check, write tests (Copy last stroke, Save + reload, Save + jump), the probe's record, `screens/inkProbe/`, `actions/inkProbe*.ts`, most of `supernote/inkProbeCalls.ts` and `domain/inkProbe.ts` | Replaced by the pen-up record and the tag step log. Helpers still used move: `sameStroke` to `domain/penUpRecord.ts`; `payloadItems`, `emrToPage` stay in `domain/penUpBuffer.ts`; `readPenUpStroke` / `readCurrentNotePath` are already in `supernote/penUpStrokeRead.ts`. ~2,400 lines. |
| Settings → Ink test as a page | What stays moves to Settings → Diagnostics (§4.2). |

Settings that stored the removed switches keep loading (unknown keys are ignored); the parse
drops them on the next save.

### 4.2 Kept (production diagnostics)

- **Tag step log** (on by default): every step of a tag and of the later stroke tagging, with the
  lasso calls timed, the insert, the saves. The device run showed each awaited line cost ~6–50 ms
  (about 20 per tag), so the lines are kept in memory while a tag runs and appended once no tag
  holds the host work (`flushTagStepLog`, also before Write Diagnostic Data reads the file).
  **Write each step at once** (Settings → Diagnostics, off) keeps the old behaviour for a crash.
- **Calm tagging section** of Write Diagnostic Data: the record (entries, reads, lasso strokes from
  it), marks from the record vs fall-backs, background recognition, later stroke tagging with the
  **loss counter**, host work, index flushes.
- **Settings → Diagnostics → Calm tagging:** the loss line ("2 strokes lost in 1 of 3 checked
  tags"), and the switches Fast lasso read, Mark from the record, Recognise in the background,
  Numbers as drawn lines, all on. They stay as fallbacks for one release and are then removed
  (backlog).

### 4.3 Later stroke tagging: retry

"105: No note-related app is bound" (one of 15 tags): the job is queued again once the plugin is
bound to the note (next life event or next pen-up), at most twice, then left untagged (the entry
is still found by its sign and stored places).

### 4.4 Device run of steps 1 and 2 (2026-12-06, 4 tags)

Number on the page 2.0–2.6 s after the tap (before 4.6–5.0 s), insert 0.5–1.0 s (before ~2 s),
tag done after 2.5–3.4 s; 13 strokes written after the lasso closed, none lost; the later stroke
tagging found every stroke. The index flush took 1.0–1.7 s (90 KB) – off the tag's path, but it
held up the job next to it; its cost is in `supernote-host-facts.md` §5 as an open question.

## 5. Order of work and device check

1. Drawn numbers behind their switch, with the glyphs and their tests. **First device check:** a
   test note, one tag: are the digits clean open lines, no fill, no stray closing line; how long
   does the insert take (step log)?
2. Index in memory + flush + `pending.json`, with tests for the pending merge and the outside-change
   replay (pure parts in `domain/`).
3. Clean-up (§4.1) and the Diagnostics section, the retry (§4.3).
4. CHANGELOG, PRIVACY (no change in what is stored; the pending file is a copy of an entry),
   `docs/dev/supernote-host-facts.md` (the index-write finding, the text box insert cost).

Device test after the build: 6 tags on a test note with 5 dashes after each tap; the number should
appear after ~2.5–3 s; dashes lost only right after the tap and around the number appearing;
Write Diagnostic Data: flush < 300 ms, insert < 1.2 s.

## 6. Expected timing

| Step | Now (test e) | Expected |
|---|---|---|
| Lasso read | 0.35–0.75 s | same |
| Look-back (record) | 0.25–0.65 s | same |
| Redraw wait (pending entry written in it) | to 0.9 s after the box closed | same |
| Save before insert | 0.2–0.37 s | same |
| Insert | 1.7–2.4 s | ~0.6–1.2 s (geometry only; to be measured) |
| **Number on the page** | **3.6–4.2 s** | **~2.5–3 s** |
| Save after insert | 0.3–0.5 s | same |
| Index flush | 1.5–2 s, in the way | < 0.3 s, after everything |
