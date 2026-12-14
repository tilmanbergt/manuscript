# Technical design: pick a mark for "?" text in the Review (#114)

Tagged text that found no mark ("?", To decide `noMark`) can be linked to a mark that is already
on the same page, from within the Review. Today's Select mark (back to the note, draw or lasso the
mark, tap Insertion or Replacement) stays as the fallback. Requirements and screens as agreed with
Tilman on the board "Pick a mark in the Review – mockups" (steps 1–4 and 3b) and in #114.

The guiding rule for this design: **no new way of writing marks onto the page.** Linking from
the Review is Select mark with the strokes taken from the page instead of from a lasso.

## 1. What the user gets

1. The "?" panel (`DecidePanel`, kind `noMark`) offers, under "Put it in the text", first
   **Pick a mark on this page ›**, then Insert right here, then **Draw a mark in the note ›**
   (today's Select mark, renamed). Pick is shown only when the page has at least one candidate.
2. Pick mode: the panel closes; a strip under the header says
   `Text 3 "without warning…": tap the mark it belongs to` with `Cancel`. The page view stays as
   it is; frames around the candidates' words and rings around their signs are laid over it.
   Carets without text are not drawn into the page: their row under "To decide on this page" is
   framed. Nothing else reacts to taps.
3. A tap on a candidate opens the panel with a preview: `Text 3 replaces "quickly"` (or
   `Text 3 goes in here`), the result line, and **Link** · Pick another · Cancel. A mark that
   belongs to another text says so: `This mark belongs to Text 2 "three times". Text 2 goes back
   to To decide with ?`.
4. Link writes to the note at once, exactly like Select mark: the "?" becomes the number, the mark
   gets its ring and number, the mark's strokes get the text's tag. The page is read again; the
   text is a normal change, Apply page applies it.

## 2. Candidates (pure, `domain/marks/pickCandidates.ts`, new)

`pickCandidates(preview, penEditId): PickCandidate[]` from what the page's reading already holds;
no new analysis.

| Source in the preview | Becomes | `taken` |
|---|---|---|
| A change of kind `delete` without `owner` (strike, strike with short lines, slash on a letter) | replacement | no |
| A To decide `unclear` item with an option whose reading is a caret (∧ V < >) or a replace mark | insertion / replacement | no |
| A change with `owner` of another pen edit, kind `replace` or `insert` | the same kind | yes: owner's id and number |

Not candidates: swaps, close-up arcs, paragraph marks, punctuation circles, space carets, notes,
`placeOpen` items, and the text's own copies. A `PickCandidate` holds `target` (the change's op id
or the To decide key: what the page and the list hit), `strokeNums`, `kind`, `place` (`PlaceAt`
for the preview), `words`, and `taken: {penEditId, number} | null`.

Whether strokes really take text is decided only once, at Link, by pass 1 (`readDeclared`), as
Select mark does today; the table above only decides what is offered. When pass 1 disagrees (rare:
it reads the same strokes), Link shows Select mark's own "Not a clear mark" reason and writes
nothing.

## 3. Pick mode and preview (screens)

- **State** in `ReviewTab`: `picking: {penEditId, page, candidates} | null` and
  `picked: PickCandidate | null`. Turning the page, closing the panel or Cancel clears both. No
  stored state: closing the Review ends pick mode.
- **Strip**: a small component above `PageBody`, one line and `Cancel` (`TextLink`). It sits at
  the top (Tilman's rule: nothing to read in the lower third).
- **`PageBody`** gets one optional prop `pick: ReadonlySet<string> | null` (the targets).
  - Signs whose key is in it get a ring (the same `MarkSign` with a thicker border).
  - The words of a picked change get a frame: the rectangles come from the same line layout as
    today's underlines (`underlineSegments` over the change's range), drawn as a box instead of a
    line. No new text layout.
  - Taps: `hitTest` stays; in pick mode a hit whose id is not in `pick` is ignored, a line tap is
    mapped to the candidate on that line (as "a tap on a line opens its first change" today).
- **`DecideList`** gets the same `pick` set: a candidate row gets a frame and its tap picks it.
- **Preview**: a small `PickPanel` in the panel slot, built from the existing parts: the head
  (`MarkSign` + title), the text's handwriting (`PenText`, read-only), the result line from
  `decideView(text, candidate.place, null, penText)` (the function the place-open panel uses), the
  taken notice, and the three actions. No Adjust here: after Link the change has Adjust… like
  every other change.
- `decideActions.ts`: new id `pickMark` ("Pick a mark on this page ›"), first in the place group,
  only when `canPick`; `selectMark` label becomes "Draw a mark in the note ›".

## 4. Link (actions, reuse of Select mark)

`attachSelectedMark` (`actions/penEditTag.ts`) is split in two without changing its behaviour:

- `attachMark(waiting, strokes: MarkStroke[], elementsByUuid, pageWidth, log)` — everything after
  the lasso: `readDeclared`, `storedMarkOf`, the next number, `linkPenEdit` on the index, then the
  page (`tagUserStrokes`, `setSnippetNumber`, `insertTagElements`) and the set-back when the page
  can't be changed. Returns the outcome as today.
- `attachSelectedMark` keeps the lasso part (`declaredStrokes(snap)`, `settleAfterLasso`) and calls
  it.

New `linkMarkFromReview(id, strokeNums)` in `actions/pickMark.ts`: reads the page's elements once
(`readPageElements`), turns the elements with those numbers into `MarkStroke`s (the same shape
`declaredStrokes` builds), calls `attachMark` inside `beginPageWrite('pickMark')`. No lasso settle
(no lasso). The Review calls it through `storeAndReread` (`useReviewWrites`), the path Insert right
here and Comment · Image already use from the Review: write, forget the page, read it again. A
failure shows in the status line; the page and index are as before.

## 5. A mark taken from another text (3b)

This is the one new write. Order as everywhere: index first, then the page, set back on failure.

1. Index: new pure `releaseMark(index, ownerId)` in `domain/penEditModel.ts`, the mirror of
   `linkPenEdit`: `mark: null`, `number: null`, `kind: 'unpaired'`, `confirmed`/`edges` cleared.
2. Page:
   - the mark's strokes are re-tagged for the new text by `attachMark` (`tagUserStrokes` overwrites
     `userData`), so nothing has to be untagged;
   - the old owner's ring and number at the mark (`markring`, `marknum` of its tag, this
     occurrence via `occurrenceOf`) are deleted with `deletePageElements`;
   - the old owner's number beside its handwriting becomes "?" (`setSnippetNumber(…, null)`, the
     call Select mark uses for its set-back).
3. Then `attachMark` for the new text as in §4.

If step 2 or 3 fails, the old owner's index entry is set back and its number restored
(`setSnippetNumber(…, number)`); a deleted ring is not redrawn (the next tag or Apply doesn't need
it; the review still links the strokes by their tag). Copies: the occurrence is the one on this
page (`occurrenceOf`), as for Select mark.

## 6. Complexity, honestly

| Part | New / changed | Size (approx.) | Risk |
|---|---|---|---|
| `pickCandidates` + tests | new, pure | 100 + 120 test lines | low |
| `decideActions` (pickMark, label) + test | changed | 15 | low |
| Split of `attachSelectedMark`, `linkMarkFromReview` | refactor + new | 60 moved, 70 new | medium: the lasso path must stay the same (existing tests, one device check of Select mark) |
| Pick mode: strip, state, `PageBody` rings/frames/tap filter, `DecideList` frame | changed | 150 | medium: `PageBody` is 596 lines and busy; only additive props |
| `PickPanel` | new | 100 | low |
| Taken mark: `releaseMark`, ring delete, "?" back, set-back | new | 80 + tests | **highest**: the only new page write; copies and set-back need care |
| Docs: help text (`markHelp.ts`), CHANGELOG, `design-overview` if touched | changed | 20 | low |

About 600 lines with tests, one working session for §2–§4 and a second for §5 and the device
round. What keeps it small: no new analysis (candidates come from the preview), no new page-write
mechanism for free marks (it is Select mark), no new text layout (frames reuse the underline
segments), and the Review's existing write-and-reread path.

**Recommendation:** build §2–§4 first (free marks: deletions, carets, unclear marks) and test it on
the device; add §5 (taken marks) right after on the same branch. If §5 turns out fragile on the
device, it can be left out of 0.5.0 without touching the rest: the candidate table then simply
doesn't offer taken marks.

## 7. Tests

- `__tests__/domain/pickCandidates.test.ts`: a page with a free strike, a caret under To decide,
  a linked replacement of another text, a swap and a close-up → exactly the first three, the third
  `taken`; the text's own copy is not offered; no candidates → `canPick` false.
- `__tests__/domain/decideActions` (existing suite): pickMark first when offered, absent otherwise,
  the new Select mark label.
- `releaseMark` in the pen-edit model tests: the entry is unpaired, number null, others untouched.
- `attachMark` through the existing Select mark tests (unchanged results), plus one for
  `linkMarkFromReview` with mocked page elements: the right strokes reach `readDeclared`, a reading
  that takes no text writes nothing.

## 8. Docs

CHANGELOG `[Unreleased]` → Added: "Pick a mark on this page". Help (`domain/markHelp.ts`, the
To decide paragraph) names Pick a mark and the renamed Draw a mark in the note. README's Review
section if it names Select mark.

## Device test

1. Write a strike over a word and, away from any mark, new handwriting; tag the handwriting →
   "?". Open Manuscript → Review → the "?" row → **Pick a mark on this page ›**.
2. The strip shows at the top; the struck word is framed, its sign ringed; other signs don't react.
3. Tap the strike → preview `Text n replaces "…"` with the result line → Link → the note shows the
   number at the text and at the strike; the Review shows a normal replacement; Apply page applies it.
4. Draw a lone ∧ in a gap and tag new text without a mark → Pick → the caret's row under To decide
   is framed → tap it → Link → insertion at the caret.
5. With a linked replacement 2 on the page, tag another text without a mark → Pick → tap 2's words
   → the preview names Text 2 → Link → Text 2 shows "?" on the page and under To decide; the mark
   has the new number only.
6. Cancel in the strip and turning the page end pick mode; "Draw a mark in the note ›" behaves like
   Select mark before.
7. A page without candidates: the "?" panel shows no Pick a mark.
