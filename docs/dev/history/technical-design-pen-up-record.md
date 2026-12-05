# Technical design: pen-up record (calm tagging, increment 1)

Requirements and architecture: claude.ai project, `requirements-calm-tagging.md` and
`architecture-calm-tagging.md`. Measurements behind it: `technical-design-ink-timing-probe.md`
§9–§12 and `supernote-host-facts.md`. Branch `feature/calm-tagging`, built on
`feature/ink-probe`.

## 1. Goal of this increment

The first piece of the calm-tagging flow that stays in the product:

1. **A pen-up record:** while the plugin runs, it notes every stroke the user writes – page, number
   on the page, place, pen, and its points and pressures, read right after the pen-up.
2. **Lasso points from the record:** a tag's lasso read takes each stroke's points from the record
   when number and place match, and reads them from NOTE only for the rest. The lasso box goes away
   sooner: in probe round 3 the point reads were 0.18–0.94 s of a 0.5–1.6 s lasso read, and 2 of 5
   dashes written right after the tap were lost while the box was still on screen.
3. **No record reads during a tag:** while a tag runs, the record notes pen-ups but defers their
   point reads until the tag has ended (round 3: two record reads hung for 0.8 s and 5.6 s while a
   tag changed strokes, the second time NOTE crashed).

Everything else in the tag stays as it is (order of steps, look-back, insert). Behind a setting,
**off by default**, until device tests show it is at least as good as today.

## 2. Behaviour

- Setting `experimental.penUpRecord` (default false), switched in Settings → Ink test as "Fast
  lasso read (pen-up record)". Off: no listener for the record, the tag reads the lasso exactly as
  today.
- On: the plugin listens to pen-ups from its start (index.js, as the probe does) for as long as it
  runs. A NOTE crash doesn't restart the plugin (start log, round 3), so the record survives it.
- A tag never waits for the record. A stroke whose read hasn't finished at the tap, or failed, or
  is older than the record keeps, is read from the lasso as today. The worst case is today's speed.
- The replaced text stays exactly the lasso's strokes: the lasso list decides which strokes; the
  record only supplies points for strokes the lasso contains.

## 3. Data and matching (domain, pure)

`src/domain/penUpRecord.ts`:

- `RecordEntry = {at, notePath, page, num, rect, thickness, penColor, penType, layerNum, maxX,
  maxY, points: XY[] | null, pressures: number[] | null, error}` – points in pen coordinates as
  read, `null` until read.
- `isLassoTrail(thickness)`: thickness 200 (round 3: `canHandwrite` is no criterion). Trails get
  an entry without points (no read), so numbers stay accounted.
- `class PenUpRecord` with a cap of 500 entries (newest kept; ~25 lines of handwriting): `add`,
  `setPoints(at, num, …)`, `find(notePath, page, num, rect)` – the newest entry with the same note,
  page and number whose rect is within 3 px on every edge (`sameStroke`), never by uuid (a uuid
  names a read, not a stroke).
- `storedStrokeOf(entry, pageSize)`: the entry as a `StoredStroke` in page pixels – points
  converted with `emrToPage` when they lie outside the page, else taken as they are.
- Counters: entries, reads, failures, deferred reads, average and longest read time, lasso
  strokes taken from the record and read from NOTE.

Jest tests: cap, match by number and place (not by number alone, not across notes or pages),
lasso trails, conversion, counters.

## 4. Host side

- `src/supernote/penUpListener.ts`: one `event_pen_up` registration that hands each payload to
  several handlers (the record and the ink probe), so the probe keeps working beside it.
- `src/supernote/penUpStrokeRead.ts` (moved from the probe's calls): `readPenUpStroke(uuid)` –
  points and pressures through `ElementDataAccessor` by the pen-up uuid; `readCurrentNotePath()`.
- `src/supernote/lassoRead.ts`: `readLasso` takes an optional `knownStroke(notePath, page, num,
  rect, pageSize)`; for each lasso stroke it asks it first and reads the points from the element
  only when it returns null. `timingsMs.strokes` then covers only those reads; new
  `snap.fromRecord` counts the others.

## 5. Actions

`src/actions/penUpRecord.ts`:

- `startPenUpRecord()` / `stopPenUpRecord()` from the setting (index.js after settings load, and
  when switched).
- On a pen-up: add an entry at once (note path from a cached `readCurrentNotePath`, refreshed on
  every life event), then queue the point read. Reads run one at a time, chained.
- `holdPenUpReads(): () => void` – while held, the queue starts no new read (the one running
  finishes). `penEditTag` and `noteTag` hold it from the tap to the tag's end, in a `finally`.
- `knownStroke` for the lasso read: `find`, then `storedStrokeOf`; only entries whose points have
  been read.

## 6. Diagnostics (R5)

- Tag step log, `lasso.done`: `fromRecord`, `readHere`, `strokesMs`.
- Write Diagnostic Data: a `penUpRecord` section with the counters (always, when the setting is
  on). The ink probe's comparison of record and lasso points (§12 of the probe design) stays in
  the probe and now uses this record.

## 7. Privacy

The record keeps stroke shapes in memory only, no text; nothing of it is written to files. The
diagnostic carries counts and times only. PRIVACY.md gets a line for the setting.

## 8. Device test

1. Ink test: "Fast lasso read" on. Tag a two-line replacement, then at once write 5 dashes; tag
   again, write 5 dashes. Count the dashes that stay.
2. The tag step log shows `fromRecord` equal to the lasso's strokes and a short `strokesMs`.
3. Same with the setting off, for comparison.
4. Tag, write 3 dashes, open the card, Save + jump: do the numbers show (repeats the round-3 test
   whose tag failed)?
5. Write Diagnostic Data.

## 9. Later increments (not here)

Insert first with a save before it; mark from the record; ink check, repair and reload in a writing
pause; recognition in the background; the record on by default and the setting removed.
