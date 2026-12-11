# Technical design: the Review shows what was just tagged (#100)

Refs #100, #98. Builds on `technical-design-review-speed.md` (cache, checks, probes) and
`technical-design-bracket-text.md` (brackets at the pen-up).

## 0. Requirements (agreed with Tilman)

- When the card opens, what the plugin itself did on the current page (texts tagged at the
  pen-up or with the lasso) is already in the list. Checking for further strokes, or for things
  deleted, may come later in the background.
- Performance is crucial for the experience; reliability too. No step may add time that isn't
  needed. Where the exact trade-off of a step is unclear, it is held back until measured.
- Three parts: (1) new paragraphs shown directly, (2) the flow for everything else, with
  particular attention to time, (3) logs, and the `+` stroke limit.

## 1. Today: what happens between the tag and the list

### 1.1 The flow

```
pen-up of the sign ──► host queue: record.points → watchBrackets → settleBrackets
                         (tag strokes, write entry to index, sign, save)  ≈ 2.4–3.7 s
                       ──► host queue: recognize (≈ 6 s avg in the last test, 20 s earlier)
                       ──► host queue: bracket.picture (generateNotePng + cropPng)
user opens the card ──► readNoteInfo (2 host calls)                   card.noteInfo
                    ──► openCachedNote: pages read before → shown at once from memory
                    ──► current page cached?  yes → shown from memory, checked in the background
                                              no  → read in the foreground ("Reading the page…")
                    ──► background queue: check cached pages, probe the others
```

The remembered reading of a page knows the tagged texts that existed when it was read. A text
tagged afterwards is missing until the background check of that page has read it again. That
check is an ordinary page read, and it runs while the tag's own recognition and picture cut keep
the host busy.

### 1.2 Measured (the five diagnostic files of 11.12.)

| Build | card.noteInfo median / max | card.firstList median / max | page.read median / max |
|---|---|---|---|
| 0e15889 (15 opens, mostly idle) | 0.21 / 2.9 s | 0.74 / 9.7 s | 0.12 / 14.7 s |
| 2a70e23 | 0.31 / 2.6 s | 2.0 / 21.9 s | 0.72 / 20.8 s |
| 1a4a2db | 0.35 / 0.42 s | 4.1 / 7.4 s | 6.1 / 9.2 s |
| c5a836f | 0.27 s | 27.7 s | 26.4 s |
| 1217f06 (the report) | 1.8 / 4.3 s | 4.2 / 8.0 s | 0.13 / 11.5 s |

In the reported read (1217f06), steps that had nothing to compute took seconds:
- page.marks: 5.0 s with 0 marks.
- page.carets: 3.7 s for one insert.
- page.getElements: up to 6.2 s, against a median of 0.1 s.

Idle, the same page reads in about 0.1–0.3 s. **The time is waiting for the host, not computing.**
The jobs running then were recognition and the picture cut. The files don't yet say which job ran
during which read: part 3 adds that.

## 2. Part 1: new paragraphs straight from the index

### 2.1 What it does

When the card opens, for each page shown from memory:
1. Take the index's active "here" insertions of that note and page: `kind: 'insertion'`,
   `placement: 'here'`, state `active`. These come from the bracket `+` and from the lasso's
   "Insert right here".
2. Keep only those the reading doesn't know (not in `base.penStates`).
3. Place each one with `locateHere`, the same function the full read uses (`placeHere` in
   `penEditReview.ts`). It is given:
   - the entry's stored `rect`, where its handwriting was tagged;
   - the reading's own textboxes (`pageText.textboxes`: rect, numInPage, font).
4. Add the result to the reading:
   - an `InsertionDraft` in `base.insertions`;
   - a `PenEditView` in `base.penEdits`, with no picture yet;
   - its state from the index, normally "waiting", so "Being read…".
5. Assemble the reading again, the same way as when a text arrives.

No host call is made: the index is in memory and the reading is in memory. The page is then
checked in the background as today, at the front of the queue. That check replaces the patched
reading with a real one.

### 2.2 Where the code goes

- `src/domain/hereFromIndex.ts` (new, pure): `withHereInsertions(base, pageText, entries)`
  returns the base with the missing "here" insertions added, and the ids it added. This builds a
  `HereTextbox` per textbox from `pageText`:
  - `lineHeight = fontSize × 1.4`, the fallback `placeHere` already uses when a textbox isn't
    measured;
  - `style` taken from the textbox: fontSize, fontPath, textBold.
  A place that stays unclear isn't added. The check puts it under To decide.
- `useManuscriptReview.openCard`: after `openCachedNote` and `currentPenStates`, it patches each
  cached page and takes the new ids' states. Patched pages go to the front of the check queue.
- `src/actions/manuscriptCache.ts`: unchanged. The patched reading is shown, not remembered. Only
  a real read is remembered.

### 2.3 Reliability

- **Where the paragraph goes.** The full read measures the first line of the nearest textbox. The
  patch takes `fontSize × 1.4`. This only changes how far the handwriting may sit above or below a
  paragraph edge before it counts as "between". In the rare edge case, the check moves the new
  paragraph one place. The check of a patched page doesn't put up "Page n changed since it was
  read" (its list was expected to change, like a page checked after the card's own write).
- **Apply.** Apply never uses a patched reading. Apply already waits for the page being checked
  (`pause`). The patched page is first in the queue, so by the time Apply runs it holds a real
  reading. If its check is still queued, Apply page and Apply wait for it: "Checking page n…".
- **The current page is not in memory.** Then nothing is patched. The page is read in the
  foreground as today, and that read finds the entry.
- **Moved handwriting.** The entry's stored rect is used until the check reads the strokes'
  current place. Moving tagged text between tagging and opening the card is rare. The check
  corrects it.

### 2.4 Time

There are no host calls. The cost is one pass over the index (already in memory) and
`locateHere` per new entry, well below 1 ms. Nothing is added to card.firstList.

## 3. Part 2: everything else (replacements, ○ texts, comments, images)

Their place is a mark on words. Only a page read with measured textboxes can place it, so they
cannot be patched like part 1. Three steps were proposed. Each is listed with its cost.

### 3.1 Step A: hold the host jobs while the card opens and reads in the foreground

- **What:** from the start of `openCard` until the first list shows (`card.firstList`), and
  during every foreground read, `holdHostWork()` is held. The job already running finishes. The
  ones waiting (recognitions, picture cuts, point reads of the pen-up record) start once the hold
  is released.
- **Gain:** the card no longer waits behind queued jobs, only behind the one running. In the
  reported test, recognition and the picture cut both ran during the read. With A, at most one of
  them would have.
- **Cost:**
  - Recognitions and pictures start later, by the time the foreground read takes. Idle, that is
    0.1–0.7 s.
  - Pen-up record reads wait too. While the card is open the user doesn't write on the page, so
    nothing is lost.
- **Unclear:** how much of the waiting comes from the queue, and how much from the one job
  running. A recognition can't be interrupted (no cancel without losing it, #80). If the running
  job is a recognition, A gains little. The logs of part 3 show this.
- **Recommendation:** build it. It costs almost nothing, and the gain is bounded but certain:
  every queued job behind the running one is skipped. Tilman decides with the logs whether it
  stays.

### 3.2 Step B: an out-of-date reading is read in the foreground

- **What:** when the card opens, the current page's reading is compared with the index. If the
  index has an active entry of the page that the reading doesn't know, and part 1 couldn't patch
  it, the reading is not shown. The page is read in the foreground.
- **Gain:** correct at once. No list that changes a few seconds later.
- **Cost:** the user waits for a full read instead of seeing a page at once. Idle that is
  0.1–0.7 s. Right after a tag it is up to the recognition still running (6–20 s), unless A
  avoids it. Today the user sees the page at once, with the new entry missing and the line
  "Reading page n…".
- **Unclear:** whether waiting 5+ s for a correct list is better than an immediate list that
  updates. It depends on how long the running job takes.
- **Recommendation:** hold back. Decide with the part 3 logs. After part 1, B only matters for
  replacements and ○ texts tagged right before opening the card.

### 3.3 Step C: re-read the page right after the write

- **What:** after a tag write (pen-up or lasso), a page read is queued on the host queue behind
  the recognition and picture of that tag. At most one per page: a second tag replaces the
  waiting one. The result becomes the page's remembered reading.
- **Gain:** when the card opens later, the reading is up to date for every kind of entry.
- **Cost:**
  - One full page read per tag, 0.1–0.7 s of host time when idle.
  - It runs while the user may still be writing. Reads don't insert, so no strokes are lost
    (that only happens with inserts and saves). But every stroke's point read waits behind it,
    and so does the next tag's pen-up work: the user's next `+` shows its pin up to one read
    later.
  - It needs the measuring module (`TextboxMetrics`) while the card is closed. That is not
    tested yet.
- **Unclear:**
  - the effect on writing and on the pin delay;
  - whether reads with the card closed behave like reads with it open (timers stop when the card
    is closed, see the bracket design §5);
  - battery.
- **Recommendation:** hold back. Part 1 covers the reported case. B or C only matter for
  replacements and ○ texts, and the logs show first how often that case happens and how long it
  waits.

## 4. Part 3: logs and the `+` limit

### 4.1 Logs (Write Diagnostic Data)

- **`timings`:**
  - `card.open` gets three fields:
    - `currentFrom`: `cache`, `patched` or `read`;
    - `patched`: the number of insertions patched;
    - `hostJob`: the label of the host job running when the card opened, with how long it had run.
  - Each `page.read` gets `hostJobAtStart` and `hostJobAtEnd`, which are labels or null, and
    `hostQueued`, the number of jobs waiting.
- **`HostQueue.snapshot()`:** gets `current` (label) and `currentMs` (how long it has run). It
  also gets `lastJobs`: the last 12 jobs, each with label, waited ms and ran ms.
- **`calmTagging.review`:** the last 12 card opens: when, current page, `currentFrom`,
  noteInfo ms, firstList ms, the host job at open, patched ids, and for each patched page whether
  its check confirmed the patch or moved it.

### 4.2 The `+` limit

`SIGN_MAX` (the longest stroke of a `+`) goes from 80 px to 130 px. The rejected `+` of the test
had a 101 px vertical line next to a 68 px horizontal one. Brackets aren't affected:
- a bracket stroke has hooks;
- `straightSegment` only applies to sign strokes.

The circle has its own size check (`isNumberCircleShape`). A test is added with the 101 px `+`
from the device test.

## 5. Files

| File | Change |
|---|---|
| `src/domain/hereFromIndex.ts` (new) | `withHereInsertions` (part 1) |
| `__tests__/domain/hereFromIndex.test.ts` (new) | Gap between paragraphs, new box at the end, unclear left out, entry already known left out, same result as `placeHere` with the fallback line height |
| `src/screens/manuscript/useManuscriptReview.ts` | Patch the cached pages on open; patched pages first and quiet in the check queue; Apply waits for their check |
| `src/domain/manuscriptPages.ts` | `openingQueue`: patched pages first |
| `src/actions/hostWork.ts`, `src/domain/hostQueue.ts` | Snapshot `current`, `currentMs`, `lastJobs`; hold during open (step A) |
| `src/actions/markerPageAnalysis.ts` | `page.read` details: host job at start and end |
| `src/domain/marks/shapes/bracket.ts` | `SIGN_MAX` 130 |
| `__tests__/domain/bracketText.test.ts` | The 101 px `+` |
| `CHANGELOG.md` | "Texts just tagged as new paragraphs show in the Review as soon as it opens." |

## 6. Steps

1. Part 1 with tests.
2. Part 3: logs and `SIGN_MAX`.
3. Step A: hold during card open and foreground reads.
4. Device test. Then decide B and C with the logs.

## 7. Device test (goes into #100)

1. Open the Review once on a page, so it is remembered. Close it.
2. Write text, `[ ]`, `+` at the end of the page. Wait for the pin.
3. Open the card at once. The new paragraph is in the list immediately, as "Being read…". There
   is no "Reading page…" before it.
4. Wait for the text. It replaces "Being read…". The paragraph stays where it was.
5. Same with the lasso: tag text without a mark, "Insert right here", open the card. It shows at
   once.
6. Draw a `+` with a long vertical stroke (about 2 cm). It is accepted.
7. Write Diagnostic Data:
   - `calmTagging.review` shows `currentFrom: patched` with the id;
   - the `card.open` timing shows the host job running at the time.
   Send the file.

## As built

- **Part 1:**
  - `src/domain/marks/place/hereInsertion.ts` holds the placing that is shared:
    `hereInsertion`, `fallbackLineHeight`, `DEFAULT_NEW_BOX_STYLE`. `placeHere` in
    `penEditReview.ts` now only measures and calls it.
  - `src/domain/hereFromIndex.ts` (`withHereInsertions`) adds the missing "here" insertions to a
    remembered reading. It takes the entry's `strokeRects` bounds, like the page read, falling
    back to its rect.
  - `src/actions/hereOnOpen.ts` (`withNewParagraphs`) does this for every page shown from memory.
    It uses `peekPenEditIndex` and `knownPageWidth`, the note's page width as last read, which is
    kept across card opens.
- **Never applied:** an insertion placed this way carries `provisional: true`. `newParagraphOf`
  gives it no apply plan, so Apply never takes it, even once its text is there. The page's check
  replaces the reading. This replaces the "Apply waits for the check" of §2.3, and is simpler.
- **Checks:** pages with placed paragraphs are checked first and quietly (`quietChecks`). Their
  check is taken even when it reports the page as unchanged.
- **Step A:** `openCard` holds the host queue from its start until the first list shows, with a
  release in `finally`. Holds during later foreground reads (Read more pages, after writes) were
  not added: those happen with the card open, when nothing new is tagged.
- **Logs:**
  - `HostQueue` keeps the running job (`runningJob`) and the last 12 jobs, each with how long it
    waited and ran (`snapshot().lastJobs`). `hostWorkNow()` reads them.
  - `src/actions/reviewOpenLog.ts` feeds `calmTagging.review`:
    - `opens`: currentFrom, noteInfoMs, firstListMs, the host job at open, the ids patched, and
      what the check kept;
    - `reads`: page, ms, kind, and the host job at start and end.
  - `page.read` timings carry the same host fields. `card.open` carries `patched` and `hostJob`.
- **The `+` limit:** `SIGN_MAX` is 130.
