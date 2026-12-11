# Technical design: handwriting in brackets becomes text (#98)

New text is written straight onto the page, without a lasso: the user puts the handwriting in a
pair of brackets `[ … ]` and draws a sign to the left of the opening bracket that says what the text
is. The plugin notices the brackets as the pen lifts, recognises the text in the background and
puts it in the Review. Requirements as agreed with Tilman in the project thread, with the screen
draft in the UI board (third row: "Brackets on the note", "Brackets: detection and background
flow"): https://claude.ai/artifact/XTKbA2jnSdgUsXGGAgxvsq

- **Brackets:** an opening `[` and a closing `]`, drawn one right after the other, after the text.
  Together they mark a rectangle; everything inside it that isn't tagged otherwise is the text. One
  line of text works as well as many.
- **The sign, always drawn** (left of `[`, right before `[` or right after `]`):
  - `+` - a new paragraph where the handwriting is ("Insert right here"). No mark is looked for.
  - `○` (a small closed circle) - the text belongs to the mark written right before it: right
    before the text's first stroke, or between the text and the brackets. Whether it is an
    insertion or a replacement is the mark's (∧ or strike); no letter says so.
  - No sign, an unclear sign, or `○` without a mark in that window: the text waits under To
    decide. Nothing is guessed from timing alone.
- **The shape alone decides.** A bracket is recognised from its own points; no textbox is read
  while the user writes.
- **Recognition starts at once** when the pair is found, in the background.
- **Signs on the page:** the plugin's pin (for `+`) and number (in the `○` and at the mark) are
  written when the Review opens, not while the user writes (§2).
- **Picture:** cut from a picture of the page, made in the background once the page's recognitions
  are through; other elements inside the rectangle may show on it (Tilman: fine).
- Comment and Image keep the lasso ("Keep as…", #97); a sign for them may come later.

## 1. What is there

- **Pen-up record** (`actions/penUpRecord.ts`, `domain/penUpRecord.ts`): every pen-up arrives with
  the plugin's card closed, with the stroke's number, page, rect and thickness
  (`supernote-host-facts.md`); its points are read right after on the host queue (24–49 ms for
  59–357 points). It keeps the last 500 strokes (`RECORD_CAP`) of the strokes written since the
  plugin started.
- **Look-back** (`domain/marks/pass1.ts`, `readLookBack`): the newest mark in a window of strokes,
  from the strokes alone (caret, strike, slash, the user's number circle); used by the tag and by
  "mark from the record" (`technical-design-pen-up-record.md` §4).
- **Background recognition** (`actions/backgroundRecognition.ts`): recognises a stored entry on the
  host queue, no timers, no page writes; the Review waits for a recognition in flight
  (`recognitionInFlight`).
- **Insert right here** (`domain/marks/place/here.ts`, `placement: 'here'`, the pin sign of
  `technical-design-place-here-pin.md`).
- **The user's number circle** (`domain/marks/shapes/numberCircle.ts`): a closed round stroke the
  plugin writes the number into (`technical-design-mark-number-circles.md` §3.3).
- **Writing a tag** (`actions/sidemarkWrite.ts`): tags the strokes, stores the entry, inserts the
  signs, saves; `tagStrokesByPlace` (`supernote/penEditElements.ts`) finds strokes by place.
- **Pen rest** (`actions/deferredStrokeTag.ts`, `penRests`, 1.5 s without a pen-up): used once,
  to tag a text's strokes after its signs are on the page ("insert first",
  `technical-design-pen-up-record.md` §9).

## 2. Pen rest and page writes: none while writing

Tilman asked whether waiting for a resting pen is used anywhere, else to leave it out. It is used
once (§1), but it can't carry this feature:

- The plugin's timers stop while its view is closed (`supernote-host-facts.md`): `penRests` waits
  on `setTimeout`, so with the card closed it waits until the user opens the plugin anyway.
- Strokes written during an insert and the save after it are dropped by NOTE's reload (same
  file). Writing the pin or a number while the user is writing risks losing their ink.

So nothing in this feature waits for a resting pen, and nothing writes to the page while the
user writes. Everything that runs with the card closed is driven by pen-ups and by chains of NOTE
calls: reading points, finding brackets, storing the strokes, recognising. Everything that writes
to the page (tags on the strokes, pin, numbers) and the picture run when the Review opens the page
(§6). The plugin's answer on the page is therefore the Review's first step, not an instant one;
until then the brackets themselves are the user's record.

## 3. Shapes (`src/domain/marks/shapes/bracket.ts`, new, pure)

All lengths in page pixels; the thresholds are named constants, set from the first device test.

- `analyzeBracket(points): {side: 'open' | 'close'; top: number; bottom: number; x: number; rect} | null`
  - One stroke. Simplified to its corners (the same simplification the caret uses), it is three
    runs: a short one, a long one, a short one.
  - The long run is upright (within 20° of vertical) and is at least 70 % of the stroke's height;
    the height is at least `BRACKET_MIN_HEIGHT` (about one line of handwriting, 40).
  - The short runs are flat (within 30° of horizontal), each 10–60 % of the height, at the two ends
    of the upright, and point the same way: both right = `open` (`[`), both left = `close` (`]`).
  - A bracket drawn in two strokes, or rounded like a `(`, is none.
- `pairBrackets(open, close): BracketPair | null`: `close` is the pen stroke right after `open`
  (no pen stroke between); heights within 35 % of each other, tops and bottoms within 35 % of the
  taller height; `close` at least `BRACKET_MIN_GAP` (20) right of `open`. The pair's rectangle runs
  from the inside of `[` to the inside of `]`, from the higher top to the lower bottom, with
  `BRACKET_SLACK` (8) around it.
- `readKindSign(strokes, pair): 'paragraph' | 'mark' | null` - the strokes are the one or two pen
  strokes written right before `[` and right after `]`, taken only when they lie left of `[`
  (right edge at most `[`'s x plus slack) and within the pair's height:
  - `+`: two straight strokes written one after the other, each at most `SIGN_MAX` (60) long, that
    cross near their middles at roughly right angles.
  - `○`: one closed round stroke (`isNumberCircleShape`).
  - Both or neither: `null`.

Swap pieces are flat and read against a line, a caret is a V, a strike is flat: none of them has an
upright run with two flat ends pointing the same way. A single bracket is just handwriting; only a
pair written one after the other counts.

## 4. The find (`src/domain/bracketFind.ts`, new, pure)

`findBrackets(strokes: OrderedStroke[], taken: (rect) => boolean): BracketFind[]` - `strokes` in
writing order (record time, or `numInPage` on the Review's read), each with rect and points.

- Each consecutive pair (§3) gives a find: `{pair, sign, kind, textStrokes, markStrokes,
  mark: Reading | null, unclear: string | null}`.
- **Text:** the pen strokes whose rect centre lies in the pair's rectangle, other than the
  brackets and the sign, and not taken (`taken`: a stroke tagged as another entry's text, mark or
  note). None: no find.
- **Kind** from the sign: `+` → `paragraph`; `○` → `mark`; no sign → `unclear` with the reason
  "Brackets without + or ○".
- **Mark for `○`:** the window is (a) up to `LOOK_BACK_STROKES` (6) pen strokes written right
  before the text's first stroke and (b) the strokes written between the text's last stroke and
  the brackets or sign. `readLookBack` reads it (strokes alone, as for a tag). No reading →
  `unclear`, "○ but no mark right before the text". The reading's kind (caret or replace) makes the
  entry an insertion or a replacement.
- `fingerprint(find)`: the text strokes' rects, sorted - tells a later read whether the text
  changed (§7).

Reasons for the user are in `marks/reasons.ts`, without internal words (`reviewClarity.test.ts`).

## 5. While the user writes (`src/actions/bracketWatch.ts`, new)

Runs when the pen-up record is on, with a setting "Brackets turn handwriting into text"
(Settings → Diagnostics → Calm tagging, on by default).

1. After `record.setPoints` for a pen stroke, the record calls the watch (a hook in
   `onPenUp`'s host-queue job; no timer).
2. The watch looks only at the last few strokes of that page: is the newest a `]` whose stroke
   before is a `[`? Cheap: a rect test (taller than wide, at least `BRACKET_MIN_HEIGHT`) before the
   points are looked at.
3. On a pair it runs `findBrackets` over the record's strokes of the page and keeps the find in
   `bracketFindStore` (§5.1) with state `found`. A sign drawn after `]` is taken at the next one or
   two pen-ups; the kind stays open until then, or until the Review opens.
4. It stores the text strokes (`savePenEditData`, under the find's future entry id, the same
   layout a tag uses) and queues the recognition on the host queue right away (`recognizeStrokes`
   in `supernote/strokeRecognition.ts`, the serial recognizer the background recognition uses).
   The text is kept with the find.
5. A pen stroke landing in a find's rectangle later marks the find changed and queues one new
   recognition (at most one waiting per find; the job reads the strokes as they are when it
   starts).

Text written before the plugin started, or longer than the record (500 strokes, about 25 lines),
is not in the record: the find then holds what the record has and is marked `partial`; the Review
reads the rest from the page (§6).

### 5.1 Store (`src/storage/bracketFindStore.ts`, new)

A small JSON file beside the pen-edit index: `{id, notePath, page, rect, pairRects, signRects,
kind, textRects, markRects, mark, recognition, fingerprint, partial, createdAt}`. Not entries in
the pen-edit index: an entry without its sign on the page would be marked lost by the page sync.
Finds older than 14 days without a Review are dropped by housekeeping.

## 6. When the Review opens the page (`actions/markerPageAnalysis.ts`, `readPage`)

Before the pen-edit context is loaded (`loadPenEditContext`), with the page-write gate held:

1. **Safety net:** `findBrackets` runs over the page's free strokes in `numInPage` order. A pair
   without a stored find becomes one now (the record was off, the plugin restarted, or the text
   was written before); its text is recognised by the Review as for any waiting entry.
2. **Settle** each find of the page (stored or new): compare the text strokes on the page with the
   find (`fingerprint`); changed, erased or `partial` → recognise again. Then write it as an entry,
   in one page write per page, with the parts of `writeSidemark` that don't need a lasso:
   - tag the text strokes, the brackets, the sign and the mark by place (`tagStrokesByPlace`), so
     no later pass reads them as marks;
   - `paragraph`: kind `insertion`, `placement: 'here'`, the pin beside the `+`;
   - `mark`: kind from the mark, the next number of the page, written into the user's `○`
     (as for the user's own number circle) and at the mark;
   - `unclear`: kind `unpaired` (the `?` text); it shows under To decide with its reason and the
     usual choices (Select mark, Insert right here, Comment, Image).
   The find is removed from the store once its entry is written.
3. **Picture** (§8) is queued after the page's recognitions.

From here the Review treats the entry like a tagged one; nothing else in the Review changes.

## 7. Edits after the find

- Ink added inside the rectangle while the card is closed: §5 step 5.
- Erasing sends no pen-up: the Review's settle (§6.2) sees the changed fingerprint and recognises
  again.
- After the entry is written, a change is handled like any tagged text today (Recognize again).
- Brackets erased before the Review: the safety net finds no pair; the stored find is dropped.

## 8. Picture (`supernote/notePicture.ts` new, Kotlin `cropPng`)

- Once the page's recognitions are through (the host queue is empty after the settle), one job per
  page: `PluginFileAPI.generateNotePng({notePath, page, times: 1, type: 1})` into the plugin's
  temp folder, then a new method `cropPng(source, target, left, top, width, height)` in the
  plugin's native module (Android `BitmapFactory` + `Bitmap.createBitmap`) cuts each find's
  rectangle (with the sign) into the entry's picture path; `hasPicture` set.
- The page picture is written by the host from the note file; strokes NOTE hasn't saved yet may be
  missing (`supernote-host-facts.md`: some file reads show the note as last written). The device
  test checks it; until a picture exists, the Review draws the stored strokes, as for To decide.
- The temp page picture is deleted after the cut.

## 9. Help and texts

- Mark help: a page "Brackets" with two pictures (`+ [ … ]`, `○ [ … ]` with a ∧), generated with
  the other mark images (`scripts/gen-mark-images.mjs`, `scripts/marks.mjs`).
- To decide reasons: "Brackets without + or ○", "○ but no mark right before the text".
- CHANGELOG line under Unreleased; `docs/dev/design-overview.md` names the bracket watch.

## 10. Files

New: `domain/marks/shapes/bracket.ts`, `domain/bracketFind.ts`, `actions/bracketWatch.ts`,
`storage/bracketFindStore.ts`, `supernote/notePicture.ts`, tests in `__tests__/domain/`.
Changed: `actions/penUpRecord.ts` (hook), `actions/markerPageAnalysis.ts` (safety net and settle),
`actions/sidemarkWrite.ts` (the lasso-free write split out, shared), `domain/marks/reasons.ts`,
`domain/settingsModel.ts` and the Calm tagging section, the Kotlin module, mark help.

## 11. Tests (Jest, pure)

- `bracket.test.ts`: `[` and `]` from drawn point lists (straight, slanted by 10°, with a small
  hook at the ends); refused: `(`, `L`, a caret, a strike, a two-stroke bracket, one too short.
- Pairing: consecutive only; a stroke between breaks it; height and top/bottom limits.
- Sign: `+` and `○` before `[` and after `]`; a `+` right of `[` or outside the height is none.
- `bracketFind.test.ts`: text inside the rectangle; taken strokes left out; `○` with a caret
  right before the text, with a strike between text and brackets, with a mark three strokes too
  early (unclear); `+` with a caret right before (still a paragraph).
- Fingerprint: same strokes same print; one more stroke or one erased, a new one.

## 12. Increments

1. **Brackets in the Review** (§3, §4, §6 without stored finds, §9): works on its own; the text is
   recognised when the Review opens. Device test of the shapes and the settle.
2. **While writing** (§5, §7): the watch, the store, recognition in the background.
3. **Picture** (§8): page picture and native cut.

Each increment is its own commit with its device test; increment 1 already gives the whole flow.

## 13. Risks and open points

- **Thresholds** (§3) are guesses until the first device test; the diagnostic log writes each
  bracket candidate with its runs and why it was refused.
- **`numInPage` order in the Review** is the writing order only until NOTE renumbers the page
  (inserts, saves, a lasso move). The record's time order is safer; the safety net may miss a
  pair whose numbers were shuffled (then the text is just handwriting, as today).
- **Record size** (500 strokes): long texts go `partial` and are completed in the Review.
- **Page picture freshness** (§8): device test.
- **Time to the first sign on the page:** only when the Review opens (§2); the user sees nothing
  until then.

## 14. Device test

1. Write three lines of text below a paragraph, then `[` and `]` around it, then `+` left of `[`.
   Open the Review: the pin is beside the `+`, the text is a new paragraph between the two
   paragraphs, already recognised (no wait).
2. Draw a ∧ in a line of a textbox, write one line of text below, `○`, then `[` `]`. Review: the
   number is in the `○` and at the ∧; the text is inserted at the caret.
3. Strike two words, write their replacement in one line, then `[` `]`, then `○`. Review: a
   replacement with the same number at strike and `○`.
4. `[` `]` without a sign: the text is under To decide with "Brackets without + or ○".
5. Write the text, draw the brackets, then add a word inside them and erase another; Review: the
   recognised text has the change.
6. A `[` alone, a `(` and `)` pair, an `L`: nothing happens, no find in the diagnostic log.
7. Close and restart the plugin between writing and the Review: the Review still finds the pair.
8. Picture: after the Review has opened, the change panel shows the cut picture with the
   handwriting (and anything else inside the brackets).
