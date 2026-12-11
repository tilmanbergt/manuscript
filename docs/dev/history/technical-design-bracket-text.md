# Technical design: handwriting in brackets becomes text (#98)

New text is written straight onto the page, without a lasso: the user puts the handwriting in a
pair of brackets `[ … ]` and then draws a sign left of the opening bracket that says what the text
is. The plugin notices the brackets and the sign as the pen lifts, answers on the page at once,
recognises the text in the background, and the Review shows it ready. Requirements as agreed with
Tilman in the project thread; screen draft in the UI board (third row, "Brackets on the note" and
"Brackets: detection and background flow"): https://claude.ai/artifact/XTKbA2jnSdgUsXGGAgxvsq

- **Order:** text first, then the two brackets one right after the other (`[` then `]`, or `]`
  then `[`), then, optionally, the sign. Together the brackets mark a rectangle; untagged
  handwriting inside it is the text. One line works as well as many.
- **Brackets alone** start the work: the text is stored and recognised in the background. Without a
  sign nothing is written on the page; the Review lists the text under To decide, where the user
  says "new paragraph here" (Insert right here) or "belongs to a mark" (Select mark).
- **The sign**, drawn right after the brackets, left of the opening one:
  - `+` - a new paragraph where the handwriting is ("Insert right here"). No mark is looked for.
  - `○` (a small closed circle, the size of a number circle) - the text belongs to the mark written
    right before the text's first stroke, or between the text and the brackets. Insertion or
    replacement is the mark's (∧ or strike); no letter says so.
- **The answer** comes at the sign's pen-up: the pin beside the `+`, or the number written into the
  `○` and at the mark. The user waits for it before writing on (as for a lasso tag today). `○`
  without a mark in its window writes nothing: the missing answer says so, and the text is under To
  decide.
- **Shapes alone decide.** No textbox is read while the user writes.
- **Picture:** cut from a picture of the page, made in the background once the page's
  recognitions are through; other elements inside the rectangle may show (Tilman: fine).
- Comment and Image keep the lasso ("Keep as…", #97).

## 1. What is there, and what is reused

| Need | Existing code | Use |
| --- | --- | --- |
| Every stroke at its pen-up, with rect, then points | `actions/penUpRecord.ts` (`onPenUp`, `record.setPoints`), `domain/penUpRecord.ts` | the watch hooks in after `setPoints` (§5) |
| Record strokes as mark strokes | `storedStrokeOf`, `recordWindow` (`domain/penUpRecord.ts`), as "mark from the record" does | input of the shape readers |
| The mark before the text | `readLookBack` (`domain/marks/pass1.ts`) with `TakenMarks` | window of §4, unchanged |
| A closed round stroke | `isNumberCircleShape` (`marks/shapes/numberCircle.ts`) | the `○` |
| Flat run, upright, flat run in one stroke | the step mark (`analyzeStepMark`, `marks/shapes/caret.ts`): its flat runs lie on opposite sides of the upright, a bracket's on the same side | run detection shared, a new same-side test |
| Next number on the page | `nextPenEditNumber(linkedNumbersOnPage(…))` (`penEditTag.ts`) | number for `○` |
| Number at the mark, in the user's circle or a ring | `markBadges` / `markSign` (`penEditTag.ts`, `marks/markSign.ts`) | unchanged; `markBadges` moves to a shared module |
| Pin for "Insert right here" | `snippetSign(kind, box, number, here)` (`domain/penEditTags.ts`) | the answer to `+` |
| Signs first, strokes tagged later | `prepareSignsFirst` / `writeSignsFirst` (`sidemarkWrite.ts`), `tagStrokesLater` (`deferredStrokeTag.ts`), `insertTagElements` | the answer's write (§6), made lasso-free |
| Keeping tags and background work apart | `holdHostWork` (`hostWork.ts`), `beginPageWrite` (`pageWrites.ts`) | held while the answer is written |
| Storing the strokes | `savePenEditData` (`storage/penEditStore.ts`) | at the brackets, under the entry's future id |
| Recognition from stored strokes, one at a time | `recognizeStrokes` (`supernote/strokeRecognition.ts`), `recognitionInFlight` | at the brackets (§5) |
| Finding untagged strokes of an entry by place | `resolvePenEdit` → `matchByRects(entry.strokeRects, …)` (`penEditReview.ts`) | the Review finds the text before its strokes are tagged |
| Text without a mark under To decide | kind `unpaired` ("?"), Select mark, Insert right here | brackets without sign |
| Tag step log | `startTagLog` (`tagStepLog.ts`) | the answer's steps and times |

New code is only what has no counterpart: the bracket and `+` shapes, the find (text in a
rectangle, the window), the watch, a small store for finds without a sign, and the picture cut.

## 2. Writing on the page while the user writes

- **No pen rest.** Waiting for a resting pen (`penRests`, 1.5 s, used today only by
  `tagStrokesLater`) runs on timers, and the plugin's timers stop while its view is closed
  (`supernote-host-facts.md`). Nothing in this feature waits on a timer: every step is started by a
  pen-up or by the end of the NOTE call before it.
- **The sign is the trigger.** The answer is written at the sign's pen-up, as a lasso tag writes at
  the tap. Strokes written during an insert and the save after it are dropped by NOTE, so the user
  waits for the answer before writing on. The loss counter (`recordStrokesSince`, §11 of
  `technical-design-pen-up-record.md`) notices strokes that went missing; the Review shows one line
  when it happened for a bracket text.
- **Recognition doesn't hold the answer up.** Like a tag, the answer holds the host queue
  (`holdHostWork`: no new background job starts) and calls NOTE directly; a recognition already
  running goes on beside it. Whether NOTE inserts more slowly while it recognises is measured by the
  tag step log in the device test.
- **Speed:** everything but the insert is ready at the brackets' pen-up (§5). At the sign only the
  sign elements are inserted and the page saved: numbers are drawn polygons (setting "Drawn
  numbers", on by default), measured at 0.6–1.1 s per insert on the A5 X, plus the save.

## 3. Shapes (`src/domain/marks/shapes/bracket.ts`, new, pure)

Page pixels; thresholds are named constants, set after the first device test.

- `analyzeBracket(points): {side: 'open' | 'close'; top; bottom; x; rect} | null` - one stroke,
  always drawn in one go (Tilman: a bracket in two strokes is none). Thresholds from Tilman's
  writing sample (page pixels: one-line brackets 115–140 high, several lines 390–450; hooks 35–100
  long whatever the height; a hook rising by 17°; a rounded corner):
  - Height at least `BRACKET_MIN_HEIGHT` (40, so small handwriting and full pages work too).
  - Both ends of the stroke lie on the same side of the upright, one near the top, one near the
    bottom: right = `open` (`[`), left = `close` (`]`).
  - Hooks: each end is `BRACKET_HOOK_MIN`–`BRACKET_HOOK_MAX` (15–150) away from the upright, an
    absolute length (a share of the height fails for tall brackets), and rises or falls at most
    30° from its corner. Corners may be rounded, but halfway along, a hook is still within
    `max(8, 35 % of its length)` of its end's height: a `(` bends all along and is none.
  - The upright: the stroke's middle half (by height) stays within `max(20, 15 % of the height)`
    of one x; slanted a little is fine.
- `pairBrackets(a, b): BracketPair | null` - `b` is the pen stroke right after `a`, one `open` and
  one `close` in either order, the `open` one left of the `close` one by at least `BRACKET_MIN_GAP`
  (20); heights within 35 % of each other, tops and bottoms within 35 % of the taller height. The
  rectangle runs from inside `[` to inside `]`, from the higher top to the lower bottom, with
  `BRACKET_SLACK` (8).
- `readPlus(a, b, pair)`: two straight strokes written one after the other, each at most
  `SIGN_MAX` (60) long, crossing near their middles at roughly right angles, left of `[` (right
  edge at most `[`'s x plus slack) and within the pair's height. The first stroke alone triggers
  nothing.
- `readCircle(a, pair)`: `isNumberCircleShape(a)`, at the same place.

Swap pieces are flat and read against a line, a caret is a V, a strike is flat, and a step mark
(_|‾) has its flat runs on opposite sides: none has an upright run with two flat ends pointing the
same way. A single bracket is handwriting; only two
written one after the other count.

## 4. The find (`src/domain/bracketFind.ts`, new, pure)

`readFind(strokes: OrderedStroke[], pair, taken: TakenMarks): BracketFind | null` - `strokes` in
writing order (record time; `numInPage` in the Review's safety net), each with rect and points.

- **Text:** the pen strokes whose rect centre lies in the rectangle, other than the brackets, and
  not taken (another entry's text, mark or note). None: no find.
- **Mark:** the window is (a) up to `LOOK_BACK_STROKES` (6) pen strokes written right before the
  text's first stroke and (b) the strokes written between the text's last stroke and the first
  bracket. `readLookBack(window, taken)` reads it, as for a tag. The reading is kept with the find
  whatever the sign turns out to be; only `○` uses it.
- `fingerprint(find)`: the text strokes' rects, sorted.
- `kindOf(find, sign)`: `+` → insertion, `placement: 'here'`; `○` with a reading → the reading's
  kind; `○` without one, or no sign → `unpaired` with its reason.

Reasons, without internal words (`marks/reasons.ts`, `reviewClarity.test.ts`): "Brackets without
+ or ○", "○ but no mark right before the text".

## 5. At the brackets' pen-up (`src/actions/bracketWatch.ts`, new)

On when the pen-up record is on, with a setting "Brackets turn handwriting into text" in Settings
→ Diagnostics → Calm tagging (on by default).

1. `onPenUp`'s host-queue job calls the watch after `record.setPoints`.
2. A cheap test first: is the newest stroke taller than wide and at least `BRACKET_MIN_HEIGHT`, and
   so is the one before? Only then the shapes (§3) are read.
3. On a pair: `readFind` over the record's strokes of the page, then at once, without a page read:
   - an entry id; the text strokes stored (`savePenEditData`);
   - the mark's reading, the next number of the page, the places of pin and numbers prepared
     (as `prepareSignsFirst` prepares a tag's entry);
   - the find noted in `bracketFindStore` (§5.1);
   - the recognition queued on the host queue (`recognizeStrokes`, registered in
     `recognitionInFlight` under the entry id so the Review waits for it instead of starting its
     own). The text is kept with the find, then with the entry.
4. The next one or two pen-ups are checked for the sign (§3). A pen-up that is neither ends the
   wait for it.
5. A pen stroke landing in the rectangle later marks the find changed and queues one new
   recognition (at most one waiting; the job takes the strokes as they are when it starts).

Text written before the plugin started, or more than the record holds (500 strokes, about 25
lines), is not all in the record: the find is marked `partial`; the Review reads the rest (§7).

### 5.1 Store (`src/storage/bracketFindStore.ts`, new)

A small JSON file beside the pen-edit index for finds that have no entry yet (no sign, or the
answer failed): `{id, notePath, page, rect, pairRects, textRects, mark, recognition, fingerprint,
partial, createdAt}`. Not entries of the index: an entry without its sign on the page would be
marked lost by the page sync. Housekeeping drops finds older than 14 days.

## 6. At the sign's pen-up: the answer

`writeSidemark` today takes a lasso. Its signs-first path is split so the lasso is one source of
the write among two: `SidemarkSource = {notePath, page, rect, strokeRects, from}` (the lasso gives
it as today; a find gives it from the record), and the strokes to tag later are given as places
(`laterPlaces` already turns the lasso's elements into places). `settleAfterLasso` is skipped for a
find (no lasso was closed).

1. `holdHostWork`, `beginPageWrite`, a tag step log.
2. The entry (prepared at the brackets) goes into the index in memory and the pending file, as in
   `writeSignsFirst`.
3. The sign elements are inserted, saving first as today:
   - `+`: the pin (`snippetSign(…, here = true)`) beside the `+`, clear of the margin;
   - `○`: the number into the user's circle (the snippet side gets the same "number in the user's
     circle" branch `markSign` has for the mark), and at the mark by `markBadges`.
4. `tagStrokesLater` tags the text, the brackets, the sign and the mark by place; it runs when the
   timers run again (the plugin opens), and until then the Review finds the text by its rects
   (`resolvePenEdit`), as for any signs-first tag.
5. The find is removed from the store. If the insert fails, the entry is taken back (as today) and
   the find stays, so the Review offers it under To decide.

`○` without a reading: nothing is written; the find stays in the store as `unpaired`.

## 7. When the Review opens the page (`actions/markerPageAnalysis.ts`, `readPage`)

Before the pen-edit context is loaded, with the page-write gate held:

1. **Finds without an entry** (no sign, a failed answer, `○` without a mark): compared with the
   page (`fingerprint`); changed, erased or `partial` → recognised again. Then written as entries
   of kind `unpaired` with the "?" sign beside the brackets, in one page write; they show under To
   decide with their reason and the usual choices (Select mark, Insert right here, Comment, Image).
2. **Safety net:** the same shape readers run over the page's free strokes in `numInPage` order. A
   pair that is no find and no entry (record off, plugin restarted) becomes a find with its sign as
   drawn; with a sign it is written as §6 would have, else as in step 1. Its text is recognised by
   the Review as for any waiting entry.
3. **Changed text of an entry** (ink added or erased in the rectangle after the answer): the
   entry's fingerprint against the page → Recognize again, as today's button does.
4. **Picture** (§8), queued after the page's recognitions.

## 8. Picture (`supernote/notePicture.ts` new, native `cropPng`)

- Once the page's recognitions are through (the host queue is empty after the Review's read), one
  job per page: `PluginFileAPI.generateNotePng({notePath, page, times: 1, type: 1})` into the
  plugin's temp folder, then a new method `cropPng(source, target, left, top, width, height)` in
  the plugin's native module (Android `BitmapFactory` + `Bitmap.createBitmap`) cuts each bracket
  text's rectangle into the entry's picture path; `hasPicture` set. The temp picture is deleted.
- The page picture is made from the note file. The answer's save (§6) writes the page, so it is
  current for texts with a sign; for texts without one, strokes not yet saved may be missing
  (`supernote-host-facts.md`). Until a picture exists, the Review draws the stored strokes, as for
  To decide today.

## 9. Help and texts

- Mark help: a page "Brackets" with two pictures (`+ [ … ]`, ∧ then `○ [ … ]`), generated with the
  other mark images (`scripts/gen-mark-images.mjs`, `scripts/marks.mjs`). It says: brackets after
  the text, sign right after the brackets, wait for the answer.
- To decide reasons (§4); a line for lost strokes (§2).
- CHANGELOG line under Unreleased; `docs/dev/design-overview.md` names the bracket watch.

## 10. Files

New: `domain/marks/shapes/bracket.ts`, `domain/bracketFind.ts`, `actions/bracketWatch.ts`,
`storage/bracketFindStore.ts`, `supernote/notePicture.ts`, tests in `__tests__/domain/`.
Changed: `actions/penUpRecord.ts` (hook), `actions/sidemarkWrite.ts` (source instead of lasso on the
signs-first path), `actions/penEditTag.ts` (`markBadges` moved out), `domain/penEditTags.ts`
(snippet number in the user's circle), `actions/markerPageAnalysis.ts` (§7),
`domain/marks/reasons.ts`, `domain/settingsModel.ts` and the Calm tagging section, the native
module, mark help.

## 11. Tests (Jest, pure)

- `bracket.test.ts`: `[` and `]` from point lists (straight, slanted 10°, small hooks at the ends);
  refused: `(`, `L`, a caret, a strike, a two-stroke bracket, one too short. Pairs in both orders;
  a stroke between breaks a pair; height and top/bottom limits. `+` as two crossing strokes, one
  stroke alone none; `○`; both only left of `[` and within its height.
- `bracketFind.test.ts`: text in the rectangle, taken strokes left out; a caret right before the
  text, a strike between text and brackets (found); a mark seven strokes before the text (none);
  `+` with a caret right before (still a paragraph); fingerprint changes with one stroke more or
  less.
- `sidemarkWrite`: the lasso and the find give the same entry for the same strokes (source split).

## 12. Increments

1. **Brackets in the Review:** §3, §4, §7 (safety net as the only way in), §9. Text found and
   recognised when the Review opens; signs written then. Tests the shapes on the device.
2. **At the pen-up:** §5, §6, the store. The answer while writing, recognition in the background.
3. **Picture:** §8.

Each increment is its own commit with its device test.

## 13. Before building

- **Shapes from real ink:** a page with a few `[ ]` pairs (one and several lines), `+` and `○`
  and, for contrast, a caret, a strike and an `L`, read from the device (Diagnostic data with the
  pen-up record), so the thresholds of §3 start from Tilman's hand, not from guesses.
- **Where the pin goes** beside a `+` near the page's left edge: left of it if there is room,
  else above it (proposed).
- **Size of `○`:** a number circle's size (`isNumberCircleRect`); a smaller circle is not read.
  The help says so.

## 14. Risks

- Thresholds before the device test (§13); every candidate is logged with its runs and why it was
  refused.
- `numInPage` is the writing order only until NOTE renumbers the page: the safety net may miss a
  pair whose numbers were shuffled (then it is handwriting, as today). The record's time order is
  safe.
- Writing on during the answer loses strokes (§2); the help and the loss line say so.
- Long texts beyond the record go `partial` and are completed in the Review.

## 15. Device test

1. Three lines of text below a paragraph, then `[` `]`, then `+` left of `[`. The pin appears
   within about two seconds. Review: new paragraph between the two paragraphs, already
   recognised.
2. ∧ in a textbox line, one line of text below, then `]` `[` (other order), then `○`. The numbers
   appear in the `○` and at the ∧. Review: text inserted at the caret.
3. Strike two words, write the replacement in one line, `[` `]`, `○`. Review: replacement with the
   same number at strike and `○`.
4. `[` `]` without a sign: nothing appears; Review: under To decide with "Brackets without + or ○",
   Insert right here works.
5. `○` with the mark seven strokes earlier: nothing appears; Review: "○ but no mark right before the
   text".
6. After the answer, add a word inside the brackets and erase another; Review shows the changed
   text.
7. A single `[`, a `( )` pair, an `L`, a caret: nothing happens.
8. Restart the plugin between writing and the Review (no sign drawn): the Review still finds the
   pair.
9. Write right after drawing the sign, without waiting: the Review shows the lost-strokes line.
10. After the Review opened: the change panel shows the cut picture.

## 16. As built

- **Shapes** (`domain/marks/shapes/bracket.ts`): as §3, plus a flat-hook test (halfway along, a
  hook is within `max(8, 35 %)` of its end's height), which tells a `(` from a rounded `[`.
- **Find** (`domain/bracketFind.ts`): `findBrackets`, `bracketPlan` (kind, pin, wait reason, the
  stroke ids by role), `bracketBadgeRect`, `finishesBracketSign` (the pen-up trigger).
- **Writing** (`actions/bracketSettle.ts`): one path for the Review and the pen-up. The page's
  free strokes are read (points only for bracket-sized strokes next to each other, their sign
  neighbours, and the mark's window), each find is written through `writeSidemark` with a
  `SidemarkSource` (no lasso: no redraw wait, save before the insert), the held path (strokes
  tagged at once). Brackets and sign carry the new role `frame`: excluded from the marks, removed
  with the handwriting, untagged with it. A "?" entry keeps why it waits in `bracket`
  (`noSign` / `noMark`), which To decide shows. A page read without a find is remembered by its
  bracket-sized strokes and stroke count, so a page of tall letters isn't read again.
- **Review** (§7): `readPage` settles the page before anything else and reads it again when it
  changed; all finds, with or without a sign.
- **Pen-up** (§5, §6, `actions/bracketWatch.ts`), simpler than designed: nothing happens at the
  brackets' pen-up. When the newest stroke finishes brackets with their sign (`+` or circle after
  them, or the brackets after the sign), the page is read and the signed finds are written at once,
  the same way as the Review does; recognition is queued then. So there is no find store, no
  `tagStrokesLater`, and recognition starts at the sign rather than at the brackets (a few seconds
  later than §5). Brackets without a sign wait for the Review. Counts in Write Diagnostic Data
  (`calmTagging.brackets`).
- **Help:** one page "Brackets" (one picture with both signs); the "Marks at a glance" overview now
  takes two pages on the A5 X.
- **Picture** (§8): as designed. After a settle that wrote texts, one host job per page (queued
  after their recognitions) has NOTE draw the page (`generateNotePng`, times 1, white) into the
  plugin's `pen-edits/tmp/`, cuts each text's bounds plus 12 px with the native
  `TextboxMetrics.cropPng` into the entry's `picture.png` (`supernote/notePicture.ts`), sets
  `hasPicture`, and deletes the page picture.
