# Technical design: Copies, page-free keys, and "Insert right here" on the card

Status: **built** (2026-12-01; device test open; Q1–Q4 answered by Tilman). Builds on the page-shift fix
(`technical-design-page-shift-fix.md`, device-tested 2026-12-01). Implemented together with
`technical-design-review-speed.md` (its §13 says how the two fit).

Decided 2026-12-01: no page ids for now (the layer-name design stays an idea; its host facts are
recorded). Everything below works with the badges and what is already stored.

## 0. What is left after the page-shift fix

| # | Today | After this change |
|---|---|---|
| F1 | Tagged text copied to another page (lasso copy, page copy, note copy): the entry jumps to whichever page was read last | The copy becomes its own entry and works like the original; the original stays where it is |
| F2 | The same text copied on its own page: silently merged into one entry | Same as F1: the second occurrence is a copy |
| F3 | Ignored marks are stored per page number; after a page shift they come back, and could hide nothing or the wrong thing | Found by their strokes, on any page of the note |
| F4 | Comment/image Drop and Update image read the stored page | They find the page by the badge |
| F5 | Tagging on a shifted page before the Review read it: numbers can repeat | **Stays** (Q3): Insertion or Replacement must stay quick; the Review sorts the entries out at its next read |
| F6 | "Insert right here" was on the "No mark found" card until the mark dialogue (commit `cbf3ab8` replaced "Fix in review · Insert right here · Select mark now" with "Select mark now · Later"); it is still in the Review under To decide | Back on the card; the place rule stays as it is (Q2) |

## 1. F1 + F2 — copies

### 1.1 What a copy is

`userData` travels with lasso copy, page copy and note copy (host facts). A copy carries the
original's entry id on every element: badge, number, tagged strokes, mark. So one id can stand for
several **occurrences**. An occurrence is identified by **(note, page, badge position)**: copies
are pasted somewhere else, and a copied page keeps positions but is another page.

### 1.2 Model (`domain/penEditModel.ts`)

- `PenEditEntry.copyOf: string | null` — the entry whose tags this occurrence carries. A copy has
  its own `id` (`<original id>-c<n>`), its own `state`, `page`, `iconRect` (its badge's place),
  correction, edges and Drop; recognition, picture and stored strokes are the original's
  (read through `copyOf`, nothing is copied on disk).
- `tagId(entry) = entry.copyOf ?? entry.id`: the id on the page.
- Number: a copy keeps the original's number (no write to the page). The Review shows it as
  "③ copy".

### 1.3 Which entry an occurrence belongs to (`domain/penEditSync.ts`, pure)

For each badge on the page (tag id X, rect r), the candidates are X and its copies:

1. An active candidate on **this page** whose `iconRect` is within 8 px of r → that one (nothing
   moved).
2. A candidate that is **lost**, or **dropped by an older sync**, with `iconRect` near r → found
   here (as in the page-shift fix).
3. An active candidate on **another page** with `iconRect` near r, or the only active candidate
   → **moved or copied?** Decided by its recorded page (1.4).
4. No candidate → a **new copy** of X here (copied twice, pasted elsewhere on the page, …).

Badges are matched to candidates one to one, nearest first; an entry is never matched twice.
Without a badge rect (older entries without `iconRect`): the page number decides, as today.

### 1.4 Moved or copied (`actions/penEditReview.ts`)

Only in case 3: read the candidate's recorded page (one `getElements`, about 65 ms; only when an
entry seems to have changed page, which is rare).
- Its badge is still there (within 8 px of its `iconRect`) → **copy**: a new copy entry here.
- It is not there, or the page doesn't exist any more → **moved**: the entry takes this page.
- Another note: the recorded note file still exists → copy; it doesn't (renamed, moved) → moved.

The page sync stays inside the store's queue; the read of the other page happens before it (the
plan gets the result as input), so the queue never waits on the SDK.

### 1.5 Applying, dropping and the page elements of one occurrence

All occurrences of X on a page carry the same tags, so Apply and Drop must take **only their own
occurrence's** elements. `resolvePenEdit` gets the occurrence's badge rect:
- **Badge and number:** the ones nearest to the occurrence's badge.
- **Tagged strokes and mark:** each tagged element of X goes to the nearest badge of X on the page
  (by its rect). With one occurrence on the page nothing changes.
- The mark for placing: the mark stroke nearest to the stored strike rect shifted by the badge's
  offset (as today, `rectShift`).

### 1.6 Housekeeping and the report

- A copy's stored strokes, picture and recognized text are the original's: housekeeping keeps an
  original's entry and folder while any copy of it is kept (`technical-design-review-speed.md`
  §13.3).
- The report's `penEdits` shows `copyOf`; the sync log has a `copied` list.

## 2. F3 — ignored marks without page numbers

An ignored item's key is its rect (± 4 px) and a hash of its stroke points
(`domain/marks/toDecide.ts`). That is unique enough on its own: a copy elsewhere has another rect.
- `ignoredOnPage(file, notePath, page)` becomes `ignoredInNote(file, notePath)`: all keys of the
  note, whatever page they were stored for. The file's format stays (old files keep working);
  new keys still go under their page.
- After a page shift an ignored mark stays ignored; a mark that happens to sit at the same place
  with the same strokes on another page is the same strokes (a page copy) and stays ignored too.

## 3. F4 — comments and images find their page

`dropNote` and `updateNoteImage` (`actions/noteEdit.ts`) call `findBadgePage(notePath, id, hint)`:
the stored page first, then the others nearest first; it stops at the first page with the badge.
Not found → the same error as today. The found page is written back to the entry.

## 4. F5 — no tag-time check

Decided (Q3): the tag reads nothing more than today. After pages were inserted or deleted, a text
tagged before the Review read that page may get a number the page already shows; the Review lists
both, and nothing is lost.

## 5. F6 — "Insert right here" on the card again

### 5.1 The card (`screens/penEdit/PenEditOutcomeScreen.tsx`)

"No mark found for this text": **Select mark now** (primary) · **Insert right here** ·
**Comment** · **Image** · **Later**. Insert right here stores the placement
(`placePenEditHere(id)`, exists) and closes the card. The text keeps its "?" on the page and shows
in the Review under New text with its place, or under To decide when the place is unclear. Select
mark later still works (it sets the placement back to the mark).

### 5.2 The place

Unchanged (Q2): `domain/marks/place/here.ts` as built with the fine marks.

### 5.3 An insertion whose place is unclear (Q4)

The card opens only when no mark was found: while tagging, nothing checks the place. An insertion
whose caret was found but whose place is unclear only shows up in the Review, under To decide,
where Insert right here is already offered (`placeOpen` with `canPlaceHere`). Nothing to add.

## 6. Files

| File | Change |
|---|---|
| `domain/penEditModel.ts` | `copyOf`; `tagId`; `newCopyEntry` |
| `domain/penEditSync.ts` | occurrences: badges matched to candidates (1.3); `moved or copied` as input |
| `actions/penEditReview.ts` | reading the recorded page for case 3; `resolvePenEdit` per occurrence |
| `actions/editMarkerDrop.ts`, `actions/markerApply.ts` | remove only the occurrence's elements |
| `domain/housekeeping.ts` | keep an original's entry and folder while a copy lives |
| `domain/marks/toDecide.ts`, `storage/ignoredMarks.ts` | `ignoredInNote` |
| `actions/noteEdit.ts` | `findBadgePage` |
| `screens/penEdit/PenEditOutcomeScreen.tsx` | Insert right here on the card |
| Review rows (`screens/manuscript/…`) | "③ copy" |
| `domain/reportSections.ts`, `domain/penEditSync.ts` | `copyOf`, `copied` in the report |
| `CHANGELOG.md` | Fixed: copied tagged text works as its own change; ignored marks stay ignored after pages move; Insert right here is on the "No mark found" card again. |
| `docs/dev/design-overview.md`, `domain/markHelp.ts` | occurrences and copies; Insert right here on the card |

## 7. Steps

| Step | Content |
|---|---|
| C1 | F6: the card (small, independent, first) |
| C2 | F3 + F4 |
| C3 | F1 + F2: model, occurrences in the sync, moved-or-copied read, per-occurrence apply/drop, tests |

The order with the review-speed steps: `technical-design-review-speed.md` §13.4.

## 8. Device test

1. Tag text with no mark before it → card: Insert right here → the Review shows it as a new
   paragraph where it is written; Apply puts it there.
2. Lasso-copy a tagged replacement (text, badge, mark) onto another page and onto its own page →
   the Review lists the original and "③ copy" on each page; both apply; the original stays put
   when you switch pages back and forth.
3. Copy a page with tagged text in the page overview → both pages show the change.
4. Ignore an unclear mark, insert a page before it → it stays ignored.
5. Drop a comment after inserting a page before it (without opening the Review first).

## 9. Decisions (Tilman, 2026-12-01)

- **Q1** A copy keeps the original's number; the Review shows "③ copy". Nothing is written to the
  page when a copy is found.
- **Q2** The place rule of Insert right here stays as it is; only the card button was missing.
- **Q3** No page check when tagging: Insertion or Replacement must stay quick.
- **Q4** Insert right here also for an insertion with an unclear place: yes; it is already offered
  in the Review (the card can't know the place, §5.3).

## As built

Branch `feature/review-speed-copies` (steps C1–C3 between the review-speed steps). `npm run check`
passes; the device test (§8) is open.

- **C1** The card: Later · Insert right here · Select mark now in the button row, and below them
  "Or keep it as a note on the paragraph beside it:" with Comment · Image (five buttons don't fit
  one row of the card).
- **C2** `ignoredInNote`; `readIgnoredMarks(notePath)` without a page. `findBadgePage(entry)` in
  `actions/noteEdit.ts` looks for the occurrence's tag (the original's for a copy), nearest pages
  first, and writes the page found back.
- **C3**
  - Model: `copyOf`, `at` (where an occurrence's badge was last seen, written only when it is more
    than `SAME_PLACE_PX` = 12 px from `iconRect`), `tagId`, `storageId`, `badgeAnchor`,
    `nextCopyId`, `newCopyEntry`, `originalIdOf` (from an id alone, for pictures and strokes).
  - Sync (`domain/penEditSync.ts`): badges with rects instead of a set of ids; steps 0–4 of its
    header; `syncQuestions` collects the "moved or copied" questions, `answerSyncQuestions` reads
    each recorded page once (another note: copy when its file exists). A question without an answer
    counts as moved, as before. The plan has `copied` and `moved` (badge moved on its page).
  - `domain/penEditOccurrence.ts` `occurrenceItems`: each tagged element goes to the nearest badge of
    its tag; used by `resolvePenEdit` (and so by Apply and Drop), `setSnippetNumber`,
    `replaceSnippetSign`, `removeSidemarkTags`. The strike of a replace mark is now matched with the
    badge's shift.
  - Recognition: a copy is recognized once with its original's strokes; a waiting entry whose tag
    was recognized meanwhile takes that text without recognizing again.
  - The Review: "· copy" after the row's label and in To decide's summaries; the report's
    `penEdits` has `copyOf`, the sync log `copied`.
  - Housekeeping keeps an original's folder while a copy is kept (see review-speed As built for the
    stored text). Update image on a copy stores the strokes in the original's folder: the original
    and its copies share one picture.
