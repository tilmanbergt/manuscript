# Technical design: pen-up record, mark from the record, background recognition

Calm tagging, first increment. Requirements and architecture: claude.ai project,
`requirements-calm-tagging.md` and `architecture-calm-tagging.md`. Measurements behind it:
`technical-design-ink-timing-probe.md` §9–§12 and `supernote-host-facts.md`. Branch
`feature/calm-tagging`, built on `feature/ink-probe`.

## 1. Goal

Three pieces of the calm-tagging flow that stay in the product, each behind its own switch in
Settings → Ink test, **all off by default** until device tests show they are at least as good as
today. Built in this order, one commit each, so one can be switched off or taken out alone:

| Switch | Setting | Needs |
|---|---|---|
| Fast lasso read | `experimental.penUpRecord` | – |
| Mark from the record | `experimental.markFromRecord` | Fast lasso read |
| Recognise in the background | `experimental.backgroundRecognition` | – |

1. **Pen-up record + fast lasso read:** while the plugin runs it notes every stroke the user
   writes – note, page, number, place, pen, and its points and pressures read right after the
   pen-up. A tag takes the lasso strokes' points from it and reads from NOTE only the rest, so the
   lasso box goes away sooner (round 3: point reads were 0.18–0.94 s of the lasso read, and 2 of 5
   dashes written right after the tap were lost while the box was on screen).
2. **Mark from the record:** the look-back (0.4–0.8 s, up to 14 element reads one by one) becomes
   one number-list read plus one element read per mark stroke (~0.1–0.2 s).
3. **Background recognition:** a tag's handwriting is recognised right after the tag, so the
   review shows the text at once (today 6–8 s when the review opens).

Not in this increment: insert first with a save before it; ink check, repair and reload in a
writing pause; the record on by default. The order of the tag's steps stays as it is.

## 2. Rules for all three

- **One plugin request to NOTE at a time, outside the tag.** The record's point reads and the
  background recognition share one queue (`hostWork`) that pauses while a tag runs: pen-ups are
  still noted at once, only the follow-up requests wait. Round 3: two record reads hung for 0.8 s
  and 5.6 s while a tag changed strokes, the second time NOTE crashed; until we know whether the
  overlap mattered, nothing overlaps.
- **Never worse than today.** A tag never waits for the record. Whatever the record can't vouch
  for is read from NOTE as today.
- **The lasso stays the truth** for which strokes are the text; the record only supplies points
  for strokes the lasso contains, and suggests the mark, which NOTE then confirms.
- **Identity = note + page + number + place** (rect within 3 px on every edge, `sameStroke`).
  Never uuid: a uuid names a read, not a stroke.

## 3. Pen-up record

### 3.1 Domain (`src/domain/penUpRecord.ts`, pure, Jest-tested)

- `RecordEntry = {at, notePath, page, num, rect, kind: 'stroke' | 'trail' | 'other', thickness,
  penColor, penType, layerNum, maxX, maxY, points: XY[] | null, pressures: number[] | null,
  error}`. Points in pen coordinates as read, `null` until read.
- `kindOf(type, thickness)`: type 0 with thickness 200 → `trail` (the lasso's own stroke; round 3:
  `canHandwrite` is no criterion); type 0 → `stroke`; anything else (shapes, type 700) → `other`.
  Trails and others are kept without points, so their numbers are accounted.
- `class PenUpRecord`, cap 500 entries (newest kept, ~25 lines): `add`, `setPoints`, `find(note,
  page, num, rect)` (newest match), `onPageBelow(note, page, num)` (entries with a smaller number,
  newest first), counters.
- `storedStrokeOf(entry, pageSize)`: a `StoredStroke` in page pixels – points converted with
  `emrToPage` when they lie outside the page.
- `markStrokeOf(entry, pageSize)`: a `MarkStroke` (`id: rec:<num>`, number, rect, page-pixel
  points, `straightLine: false`).

### 3.2 Host side

- `supernote/penUpListener.ts`: one `event_pen_up` registration handing each payload to several
  handlers (record, ink probe).
- `supernote/penUpStrokeRead.ts` (from the probe): `readPenUpStroke(uuid)` (points, pressures),
  `readCurrentNotePath()`.

### 3.3 Actions (`src/actions/penUpRecord.ts`)

- Started and stopped from the setting (index.js after settings load, and when switched).
- On a pen-up: `add` at once (note path cached, refreshed on every life event), then queue the
  point read on `hostWork`.
- `knownStroke(note, page, num, rect, pageSize)` for the lasso read: entries with points only.

### 3.4 Lasso read

`readLasso` takes an optional `knownStroke`; for each lasso stroke it asks it first and reads the
points from the element only when it returns null. `snap.fromRecord` counts the strokes taken from
the record; `timingsMs.strokes` covers only the remaining reads.

## 4. Mark from the record

Today (`penEditTag`): `readLookBackWindow` reads elements one by one from the lasso's lowest number
downwards (up to 14 reads), skips decorations and tagged strokes, collects up to 4 mark candidates
(`LOOK_BACK_WINDOW`), reads points for some, then pass 1 (`readLookBack`) picks the mark; the
window's elements stay alive to tag the mark strokes.

New, when the switch is on (`actions/markFromRecord.ts`, domain helpers in `penUpRecord.ts`):

1. **Window from the record:** the record's `stroke` entries on this note and page with a number
   below the lasso's lowest, newest first, as `MarkStroke`s with points, skipping those inside
   rects owned by tagged texts (`withoutOwned`), up to `LOOK_BACK_WINDOW`.
2. **No gaps:** one `getElementNumList` (written note, current at the tap – round 3: 163 of 164).
   Every listed number between the window's oldest stroke and the lasso's lowest must be one the
   record knows (stroke, trail or other). An unknown number (pasted, moved, written before the
   record started) → `getElement` for it: our decoration or a tagged stroke is skipped as today;
   anything else → fall back.
3. **Pass 1** (`readLookBack`) on that window, unchanged.
4. **Confirm:** `getElement` for each chosen mark stroke's number; it must have the same place and
   no pen-edit userData. Those elements are kept for tagging, as the look-back's are.
5. **Fall back to today's look-back** when: the record is empty or doesn't reach below the lasso,
   a gap can't be explained, a confirm fails, a window stroke is a straight line or shape
   (`other`), or no mark is found (today's look-back then has the last word, so "?" is never more
   frequent than today).

Tag step log, `lookBack.done`: `source: 'record' | 'page'`, `reason` for a fall-back, `reads`.

Jest tests: window building, gap rule, fall-back reasons, ids mapped back to confirmed elements.

## 5. Background recognition

`actions/backgroundRecognition.ts`:

- After a tag ends with an entry (tagged, or waiting for its mark), its id goes into a queue.
- The queue runs on `hostWork`, one tag at a time: `recognizePenEdit(id, page)` (exists; reads the
  stored strokes, recognises, stores the text with every occurrence of the tag). No timers: each
  job starts when the previous request has returned and no tag runs.
- The review asks `recognitionInFlight(id)` before recognising itself and awaits that instead, so
  a text is never recognised twice at once. Not finished when the plugin stops → the entry stays
  "waiting" and the review recognises it on opening, as today.
- Recognition only reads stored copies and asks NOTE to recognise; it writes nothing to the page.
  Round 1 (R1): recognising while the user writes lost no stroke.

## 6. Diagnostics (R5)

Write Diagnostic Data, section `calmTagging` (when any switch is on): the switches; record counts
(entries, reads, failures, deferred, average and longest read); lasso strokes from the record vs
read; marks from the record vs fallen back, by reason; background recognitions queued, done,
failed, average time. Counts and times only.

## 7. Privacy

The record keeps stroke shapes in memory only, no text; nothing of it goes to files.
Recognition works on the stored copies as today. PRIVACY.md: a line for the record.

## 8. Device test

1. Ink test: all three switches on. Tag a two-line replacement, then at once write 5 dashes;
   twice. Count the dashes that stay; open the review: is the text already there?
2. The tag step log: `fromRecord` equal to the lasso's strokes, `source: record` at the look-back.
3. The same with all switches off, for comparison.
4. Tag, write 3 dashes, open the card, Save + jump: do the numbers show?
5. Write Diagnostic Data.

## 9. Insert first (increment 2)

Device run 2026-12-05 (3 tags, all switches on): the number appeared 4.4–5 s after the tap. Before
the insert came tagging the user's strokes (0.5–0.6 s) and the index write (1.1–1.25 s, a
plugin file). With the switch **Insert first** (`experimental.insertFirst`, needs Fast lasso read
for the pen-rest signal), the tag of a replacement or insertion runs:

1. Lasso read and mark as before (record where switched on).
2. The rest of the 0.9 s redraw wait (`settleAfterLasso`), then the page-write gate.
3. **The index write starts and runs alongside** – a plugin file, not a call to NOTE (the picture
   and strokes are stored alongside the tag the same way already). The entry is written with
   `strokesTagged: false`.
4. **Save, insert the signs and numbers, save** (`insertTagElements` with `saveFirst`). The number
   is on the page ~2–2.5 s after the tap.
5. The index write is awaited. Insert or index write failed → the entry is taken back and the tag
   fails with a message, as today.
6. The tag ends; the user's strokes are tagged **later** (step 7). Background recognition is
   queued as before.
7. **Tagging the strokes later** (`actions/deferredStrokeTag.ts`), a job on the host queue that
   starts once the pen has rested 1.5 s (last pen-up from the record; timers run after a
   lasso-toolbar tap). It
   - checks the note is still the open one (else it leaves the entry untagged),
   - holds the page-write gate, reads the page (`getElements`) and finds the lasso's and the
     mark's strokes by place (`sameStroke` on the stored rects; a place matched by two strokes is
     skipped) – the elements read at the tap are no longer valid: inserting and saving renumber
     the page (`supernote-host-facts.md`), so they are never modified after the insert,
   - tags them (`modifyPageElements`), saves, and sets `strokesTagged` in the index when all were
     tagged.

   Round 3 showed NOTE can crash when strokes are modified while the user writes; waiting for the
   pen to rest avoids that. Until then the entry is found by its sign and stored rects, as an entry
   whose tagging failed today.

Comments and images ("Comment or Image") and Select mark keep today's order.

Tag step log: `index.started`, `index.done`, `strokes.deferred`; the later job logs under the
action `tagLater` (`strokes.later`, then `end` with wanted, matched, tagged, saved and ms).
Diagnostic (`calmTagging.tagLater`): queued, done, partial, failed, skipped. The switch is labelled
"Number first, tag strokes when the pen rests".

Device test: Insert first on (with Fast lasso read): tag, write 5 dashes at once, twice; note when
the number appears and which dashes stay; pause, then open the review: the texts are there;
Write Diagnostic Data – `strokes.later` matched all strokes.

## 10. Device run of Insert first

Five tags with all switches on (diagnostic 2026-12-06):

- The number appeared 4.8–5.6 s after the tap; before, 4.4–5.1 s. The save before the insert took
  1.1–1.6 s (in an earlier run with tagging first: 0.15 s), the insert 1.6–2.8 s (before 1.0–1.6 s).
  After the lasso NOTE is busy for ~2.5–3 s writing what the lasso changed; the old order's tagging
  and index write ran inside that time, so taking them out exposed the wait instead of saving it.
- Strokes lost: 4 of ~19 dashes. One written while the lasso was read (NOTE never registers those);
  three written during the insert and the save after it (NOTE drops them on its reload). Dashes
  written during the look-back, the redraw wait and the save before the insert stayed. Lost strokes
  did not come back.
- Tagging the strokes later: 5 of 5, every stroke found by place (up to 55), 7–10 s after the tag,
  no crash and no loss.
- Mark from the record 4 of 5 (one correct fall-back), background recognition 5 of 5 (~6.7 s each).

## 11. Defaults, loss counter and timing tests (increment 3)

**Defaults.** The four calm-tagging switches are on unless switched off (parsed `!== false`). A
settings file that already stores `false` keeps it.

**Loss counter.** The later tagging (§9) reads the page anyway. It also takes the record's pen
strokes on that note and page since the lasso box closed (`recordStrokesSince`, `strokesSince`) and
counts those no stroke on the page stands in for (`missingStrokes`, `sameStroke`). Strokes written
while the lasso is read are never noted, so this counts only what NOTE dropped after: those a repair
could bring back. An erased or lasso-moved stroke counts too (no pen-up for either); in a test note
that's known. Tag step log: the later job's `end` gets `noted`, `missing` and `missingRects`;
diagnostic `calmTagging.tagLater`: checked, tagsWithLoss, strokesMissing, strokesNoted; Settings →
Ink test shows one line ("2 strokes lost in 1 of 3 checked tags", `lossLine`).

**Timing tests** (`diagnostics.timing`, Settings → Ink test, all off; only for Number first tags):

| Test | What it does | What it shows |
|---|---|---|
| Measure how long NOTE stays busy | Before the insert, every 150 ms until 4 s after the lasso box closed: `getCurrentPageNum` (NOTE) and `getElementCounts` (note file), each timed; log `busy.probed` `[t, pageMs, countMs]` | When NOTE is idle after the lasso: the floor for any reorder |
| Insert after the lasso: at once, 1, 2, 3 s | The insert starts no earlier than that after the box closed (`insert.delay`) | Whether waiting + insert stays constant (NOTE bound) or an early insert is quick |
| No save before the insert | `saveFirst: false` | What the save before the insert costs and whether strokes before it are then lost |
| Write the index after the insert | Index written after `placed`, not alongside | Whether the concurrent index write slows the insert |
| Insert rings and numbers separately | Two inserts, each timed (`insert.part`); no busy retry | Whether the number text boxes are the expensive part |

Always logged now: `index.done` with the index write's own `ms` and `entries`; `lasso.done` with
`lassoTimings` (path, page, picture, rect, elements, pageSize, strokes, hide), to see which of
NOTE's lasso calls take the 0.6–1.5 s.

Device test: a test note; per test 3 tags with 5 dashes after each tap; Write Diagnostic Data after
each test (or once at the end, the step log keeps 400 lines).

## 12. Later increments

Repair of dropped strokes (open question: bring them back when the pen rests, or only count and
show them); the switches then removed; the probe's leftovers taken out.
