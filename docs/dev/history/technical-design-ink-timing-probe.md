# Technical design: writing while the plugin works (page-write gate and ink timing probe)

Status: approved in chat (2026-12-03). Requirements and the exploration plan: claude.ai project doc
`claude/technical-design-ink-timing-probe.md`. One build, two parts: the page-write fix (§3)
first, then the probe (§4–§8), which only observes and changes no behaviour.

## 1. The failure (device diagnostic, A5 X, build 0.3.0-alpha+4a3a758)

Tilman tagged a replacement (#10) and drew the next marks while the tag was still being written.

- Tag steps: settle waited 41 s (pen not quiet, as intended), strokes tagged 13:38:13.7, index
  entry written 13:38:13.8, insert from 13:38:16.9, save done 13:38:20.4, `placed: true`.
- The Manuscript card was opened during the insert. Its page read (`previewContext`, 71 elements)
  had the tagged strokes and the entry, but not yet the sign and numbers (the page had 75
  elements after the save). The page sync marked #10 `lost` at 13:38:17.2; its mark became a free
  marker of the preview (`markerCandidate` 118).
- The numbers were in the file, but NOTE didn't show them until a page flip; a refresh didn't.
- A write test ("new text" written during a tag): "new" and "e" stayed; "t" was never inked; "xt"
  was inked, then vanished when NOTE reloaded the page. Ink written during a tag can be lost.

## 2. Root causes

1. **Read during a write.** `writeSidemark` changes the page in four steps (tag strokes, index
   entry, insert, save). A page read in between sees an active entry of this page without its sign,
   and `planPageSync` marks it lost. Nothing in the plugin keeps reads and writes apart.
2. **Read older than the entry.** A read that starts before the entry is stored but syncs after it
   (the sync plans from the index as it is at plan time) has the same effect.
3. **Screen and ink** (not fixed here): NOTE's own copy of the page and the plugin's writes clash
   when the pen is active during a write. Which call blocks the pen and which reload drops ink is
   unknown; the probe (§4) measures it.

## 3. The fix

- `domain/pageWriteGate.ts`: a gate held by writers; readers wait until no writer holds it (at most
  20 s, then they go on with a warning). Pure, Jest-tested.
- `actions/pageWrites.ts`: the plugin's one gate. `writeSidemark` (tagging, Comment or Image) holds it
  from the tag on the strokes to the save; Select mark (`attachSelectedMark`) from the strokes' tag
  to the number's save. The settle wait before that holds nothing, so the card isn't blocked while
  the pen moves. Perf events `page.write` and `page.waitedForWrite`.
- `markerPageAnalysis.readPage` waits for the gate before it reads, and passes the read time on to
  the sync (`syncPenEditsWithPage` → `planPageSync(…, readAt)`): an entry created after the read
  is never marked lost by it.
- A lost entry whose sign is on the page again is found by the existing sync step 2; with the
  fix, a read after the save finds the sign.

## 4. Probe: requirements as decided

1. **Pen timeline.** While "Record pen timeline" is on, every pen-up is recorded in memory: time,
   page, stroke uuid, number on the page, rect where the host gives one. No page reads per stroke,
   no stroke points, no text. The first payload's field names are recorded once (the payload
   shape isn't documented).
2. **Step marks.** Every tag step (the tagging step log's lines) and every probe call (start and
   end, ok or error) is a mark in the same in-memory timeline, whether or not the step log file is
   on.
3. **Ink audit.** 3 s after a run ends, the run's page is read from the file once; every recorded
   stroke is looked up (uuid, else the same rect within 3 px). Fates are `inFile` / `notInFile`:
   the file can lag behind NOTE's screen, so "not in file" is not yet "lost". **Check again** on
   the result card reads again (after a page flip).
4. **Phase per stroke.** Each recorded stroke is placed in the call running at its time ("during
   save") or after the last mark before it ("after strokes.tag").
5. **Runs** (Settings → Ink test), each about 30 s, started from the card, which closes; the card
   opens again with the result (driven by pen-ups, §9):
   - W0 baseline: no calls.
   - W1 modify: `modifyPageElements` on one tagged probe element, every 3 s.
   - W2 insert: `insertPageElements` of one small tagged probe element, every 3 s.
   - W3 save: `saveCurrentNote` every 3 s.
   - W4 read: `getElements` of the page every 3 s.
   - R1 recognise: the newest tagged text of the page recognised again and again.
   - R2 recognise, cancel on pen-up: as R1; each pen-up calls `cancelRecognize`; the time until
     the call returns is recorded.
   - "Keep this card open while it runs" runs any of them with the card open (R3: R1 with the card
     open and closed).
   - W5: with recording on, every real tag (tagging, Select mark, Comment or Image) is a run from
     its `start` to its `end` step.
6. Probe elements carry `userData` `mnprobe:<run>`, are on the current page, and are deleted (and the
   note saved) when the run ends. Runs are meant for a test note: the card says so.
7. Write Diagnostic Data gets `inkProbe`: the pen timeline, the marks and the runs with their
   per-stroke table and counts.
8. Off by default (`diagnostics.penTimeline`); off means no listener is registered.

**Exceptions to the policy, on purpose:** the probe's write runs change the note without a preview
or backup (§2 "Your text is never lost"): they only add and remove their own small elements, on a
page the user chose by starting the run, and never touch the user's elements. The probe runs code
on every pen-up only while the user switched recording on.

## 5. Design

- `domain/inkProbe.ts` (pure, Jest): types (`PenUp`, `ProbeMark`, `ProbeRun`, `PageStroke`),
  `pushCapped`, `phaseOf`, `matchStrokes`, `summarizeRun`, `penUpOf` (raw payload → `PenUp`,
  defensive), the user data of probe elements.
- `supernote/penUpListener.ts`: registers and removes the `event_pen_up` listener.
- `supernote/inkProbeCalls.ts`: the probe's host calls (create, insert, modify, delete probe
  elements; save; read the page's strokes for the audit).
- `actions/inkProbe.ts`: recording state, the timeline buffers (1,000 pen-ups, 2,000 marks, 20
  runs), runs W0–W4, R1–R2, W5 from the tag log, the audit, the result shown by the card, the
  report section.
- `actions/tagStepLog.ts`: each step also goes to the probe's marks while recording.
- `screens/manuscript/settings/InkProbeSettings.tsx` (tab "Ink test"),
  `screens/penEdit/InkProbeResultCard.tsx`; `App.tsx` shows the result card first, as it does the
  tag outcome.
- `index.js`: the listener follows the setting from the start, so W5 records without the card ever
  opening.

## 6. Test plan

- Jest: the gate, the sync's read time, the probe's matching, phases and summaries, the payload
  parsing, the settings default.
- Device: §8 of the claude.ai doc (dashes, counts before and after the flip, the long replacement
  for W5).

## 7. Open points

- Whether the pen-up listener lives with the card closed and while NOTE blocks (W0 answers it).
- Whether pen-up payload elements carry a rect; if not, the audit matches by uuid only (fate
  `unknown` when neither works).

## 9. Device findings (first run of W0)

- Pen-ups arrive with the card closed, one per stroke, at once, with uuid, number on the page,
  0-based page and the stroke's rect (`recognizeResult`) - matching works by uuid and by rect.
- The plugin's timers stop while the user writes and fire about 4 s after the last stroke. The
  first build started a run 2 s after the card closed by a timer: the run only began after the
  user had stopped writing, so it recorded nothing. The same explains the 41 s "settle" of edit
  #10 (§1): the 0.9 s wait after the lasso was a timer.
- So a run is driven by pen-ups (§4.5 as built): it starts at the tap; every pen-up checks the
  time and starts the next call once the last one returned and 3 s have passed (recognition at
  once); the first pen-up after 30 s ends it, removes the probe squares, reads the page and opens
  the card - no timer on the way. A 500 ms heartbeat timer drives the run as well when the pen
  rests and records its own stalls (`timerGaps`, shown as "Timers stalled n× · longest x s").

## 10. Device findings (W0-W4) and the pen-rest gate (W6)

- In all five runs every stroke NOTE reported reached the page file; changing an element, saving
  and reading the page lost nothing. The heartbeat timer didn't fire once during any run.
- Inserting (W2) is different: NOTE numbers strokes in order, and the only gaps were the 9 inserted
  squares, so the listener missed nothing - but in two stretches of about 1 s (once right after an
  insert returned, once during the end-of-run delete and save) the strokes drawn on screen never
  became strokes: no pen-up, not in the file. Pen-ups after such a stretch arrive late and together
  (same timestamp). 8 of the 9 inserts cost nothing.
- **Pen-rest gate.** A short timer (100 ms) fires at once when the pen rests and only ~4 s after the
  last stroke while the user writes. Awaiting it right before an insert puts the insert into a
  writing pause. W6 is W2 with that wait before each insert; the wait is a call (`wait`) on the
  timeline and its lengths are kept per run (`waitMs`, "Waited for a pause n× · longest x s"). The
  end-of-run clean-up (delete and save) waits for it too, for every run.

## 11. Device findings (W6, hover test) and probe round 2

- **Timers stall while the plugin view is closed, and run again when the user opens it.** In the
  hover test (W6, 40 dashes, none lost) the 100 ms wait took 80.6 s: it didn't fire in pauses of
  10 s with the pen lifted away, 10 s with the pen resting on the page, or 27.5 s; it fired a few
  seconds after the user opened the plugin view by hand, as in every W6 run. Writing has nothing to
  do with it. So the pen-rest gate (§10) is no pause detector, and with the view closed the
  plugin's work may only be driven by pen-ups and by its chain of calls to NOTE.
- **Round 2** (requirements: passive, little testing for Tilman; eraser, pen tools, life cycle,
  and above all whether pen-ups can stand in for the slow reads of a tag). Everything runs only
  while "Record pen timeline" is on and goes into Write Diagnostic Data:
  - **Pen-up detail** (A1, A2, A4): per pen-up also `status`, `layerNum`, `thickness`, `maxX`,
    `maxY` and the kind of every payload field (array and its length, object and its keys,
    function); the first three payloads of each `type` are kept in full form (shapes only, no
    point values beyond the first three).
  - **Points from a pen-up** (A4, idea 1): at most every 5 s a pen-up's sample points are read
    through an accessor built from its uuid (`ElementDataAccessor`, the way the SDK builds them):
    the count, the first three points, the time taken, or the error. Shows whether the buffer can
    deliver mark shapes without reading the page, and in which coordinates.
  - **Life cycle** (B2): `registerPluginLifeListener` events on the timeline (`life:<state>`).
  - **Timer stalls** (B1): a 1 s heartbeat; every stall over 1.5 s goes on the timeline with its
    length, next to the life events.
  - **Pen info** (C6): `getPenInfo` at most every 5 s on a pen-up, at every life event and at each
    tag's start; only changes are kept. Shows whether the tool (pen, marker, eraser) is visible.
  - **Buffer against the tag** (idea 1): at each tag, the lasso's strokes and the mark's strokes
    are looked up in the pen-up buffer (by uuid, else rect), together with the pen-ups inside the
    lasso rect that the lasso didn't have, and the time the lasso read and look-back took. That is
    the time the buffer could save.
  - **Matched by** (A5): the audit counts strokes found by uuid and by rect.
  - **Check buffer** (A2, A3, idea 2): a button in Settings → Ink test reads the current page and
    sorts the buffer's strokes on it into on the page / gone (erased, undone) and the page's
    strokes into known / not in the buffer (redo, paste, older). One tap after erasing, undoing
    and lasso moves shows what the buffer misses.
  - **Existence check** (for a design that settles the mark and places the insert from the
    buffer, then only confirms the strokes are still there): five reads, each timed - the page's
    element numbers (`getElementNumList`), its element count (`getElementCounts`), one element by
    number (`getElement`), the SDK's element cache by uuid (`getCacheElement`), the points by uuid.
    Check buffer runs them on up to three strokes still on the page and three gone, so each
    method's wrong answers are counted ("Still there? numList 35 ms, all right · cache 8 ms, 2
    wrong"). Every tag runs them on its mark and first lasso strokes right after it ended (timing
    only: the numbers may have shifted by then). The lasso read keeps its parts (picture,
    elements, points).
  - **Device findings (A5 X, first round-2 run):** timers stall exactly from "view hidden" (life
    state 3, or the plugin's start) to "view shown" (state 2). Erasing (toolbar and pen),
    undo, redo and moving with the lasso send no pen-up; a moved stroke comes back with a new id
    or place, and NOTE numbers it anew. The lasso's own trail sends a pen-up like a stroke
    (type 0, thickness 200, gone right after, `canHandwrite` false). A converted shape sends type
    700 with an all-zero rect. Pen info names the tool (type 10 pen, 11 marker) and width. A
    pen-up's points read by uuid in 24-49 ms, in pen (EMR) coordinates. Existence: the number
    list (37 ms) was right for all six strokes; the element cache and the points by uuid answer
    "there" for erased strokes too; one element by number answered "gone" for all six.
  - **Follow-up:** each pen-up's `canHandwrite` right after it, a trail (thickness 200 and
    `canHandwrite` false) marked and left out of the buffer and the audits; at a pen-up every 5 s,
    whether its number is in the page's number list at once and at the next read; the element
    read records what came back per number; Check buffer counts still-there strokes found by id
    and by place.
  - **Device findings (second round-2 run, one tag on a page with text):** the uuid of a stroke
    differs between the pen-up and every read of the page (lasso, page, element by number): a
    uuid names a read, not a stroke. Strokes are matched by number and place (4 of 4 lasso
    strokes, 1 of 1 mark, 23 of 23 in Check buffer; numbers agreed every time). The number list,
    the element count and one element by number show the note as last written: a stroke is in
    them neither at its pen-up nor 5-30 s later, only after a write; the page read
    (`getElements`) shows the strokes on screen. Lassoing apparently makes NOTE write the page
    (the mark drawn 20 s before the tag was found by number), opening the view from the sidebar
    does not. A stroke moved with the lasso gets a new number and place. The lasso trail had
    thickness 200 every time, `canHandwrite` false in 3 of 4. The tag took 4.4 s: lasso read
    0.4 s, look-back 0.44 s, tagging the strokes 0.34 s, index entry to insert 1.1 s, insert
    1.0 s, save 0.3 s; the view was shown throughout, so its timers ran.
  - Not in this round: motion events (B3, cost unknown), insert right after the lasso (C3, crash
    risk), `reloadFile` / `jumpToPage` (C5), more timed runs.

## 12. Probe round 3: the record with points, refresh and repair tests

Background: the solution architecture for calm tagging (claude.ai project,
`architecture-calm-tagging.md`): a pen-up record that knows each stroke's number, place and
points, so that a tag reads almost nothing; the one insert as early as possible, with a save right
before it; lost strokes shown at once or put back. Round 3 answers what that rests on, mostly
passively:

- **Points at every pen-up:** after the `canHandwrite` check, every pen-up that isn't a lasso trail
  has its points and pressures read by uuid (one read at a time, chained) and kept for the newest
  500 strokes (`actions/inkProbeRecord.ts`). Reads, count, average and longest time and failures
  go into the diagnostic; the card's Ink test tab shows them.
- **Record against the lasso:** at each tag, every lasso stroke found in the record by number and
  place has its recorded points (converted from pen coordinates where they lie outside the page,
  `emrToPage`) compared with the lasso's: same count, largest gap in page pixels.
- **Does the lasso write the page:** at the tap, the number list is read once and the record's
  strokes of the last 2 minutes on that page are looked up in it.
- **Start log:** one line per plugin start and per life event in `probe-sessions.jsonl` in the
  plugin folder (newest 400 lines), included in Write Diagnostic Data; shows when the plugin ran,
  across restarts. Timer stalls after a lasso-toolbar tap come from the heartbeat (§11).
- **Save before the insert:** an Ink test setting makes the tag save right before its insert
  (`saveFirst`, steps `presave`/`presaved` in the tag step log). The `save` step now also carries
  `createMs`, the part of the insert spent creating the elements.
- **Write tests** (buttons, test note): *Copy last stroke* writes the newest recorded stroke of the
  page again 60 px to the right from its recorded points (`buildStrokes`, insert, save) – can a
  lost stroke be put back? *Save + reload* and *Save + jump* save, close the card and call
  `reloadFile` or `jumpToPage` to the same page – do a tag's numbers show without a page flip, and
  does ink written since stay?

## As built

(filled in after the device test)
