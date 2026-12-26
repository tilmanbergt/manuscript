# Technical design: marks read in context — several readings, the text decides (#106)

Some strokes can be more than one mark. Today the first family that fits takes them, and the text
is asked only afterwards. This design keeps every reading that fits the shape, lets the text
decide between them, and gives To decide real proposals when the text can't. Follows the device
cases #104 (`|-|` read as a caret) and #105 (close-up arc read as a V), whose shape fixes are
built (5f899bd); this design solves the cause behind them. Milestone 0.6.0.

**Status: proposal, not agreed.** Section 10 lists the questions for Tilman.

## 0. Requirements (Tilman)

1. Pass 1 may offer more than one reading for the same strokes.
2. Pass 2 decides by the text: a reading that fits the place wins over one that doesn't ("fits as a
   close-up, but as a caret it points the wrong way").
3. To decide offers several proposals when the text doesn't decide.
4. Think beyond the two device cases: every pair of marks that can be confused.

## 1. Where the code is today

- **Pass 1, `readMarks`** (`domain/marks/pass1.ts`) reads the families in a fixed order
  (paragraph marks → carets with circle or cross → close-up arcs → slashes → strikes and replace
  marks). The first family that fits takes the strokes. Only an arc carries a second reading (the
  strike, when it is flat enough).
- **Pass 2, `resolvePage`** (`domain/marks/pass2.ts`) runs its own family order and *uses* the
  strokes of a reading even when it doesn't place: a caret without text goes to To decide
  (`CARET_WITHOUT_TEXT`), a refused arc too. The next family never sees those strokes.
- The mark dialogue design (`technical-design-mark-dialogue.md` §2.6) planned "try the readings in
  rank order, the first that places wins". The family-by-family `resolvePage` replaced that.
- **To decide** already has one option per reading (`decideOptions` in `domain/marks/decide.ts`):
  where it would act and the change it would make. Refusals carry `readings`, but nearly always
  only one.
- **Tag look-back** (`readLookBack`, `pickNewestMark`) and **Select mark** (`readDeclared`) each
  have their own priority rules (caret first, newest wins, tie-breaks). An unclear Select mark ends
  as `markNotClear`.
- **Diagnostics** keep the points of small strokes (5f899bd), so device cases can be replayed.

## 2. The model

```
strokes ──► clusters ──► PASS 1: candidates per cluster ──► PASS 2: each candidate placed + evidence ──► score ──► winner | To decide (proposals)
                         (shape only, with a shape fit)     (text only)
```

### 2.1 Clusters (`domain/marks/clusters.ts`, new)

Strokes that may belong to one mark: rects closer than 30 px (inflated), at most 4 strokes, in
writing order. A larger group (handwriting) is split by writing order; strokes far from every
textbox are skipped as today. Neighbours are found through a coarse grid of the page (cells of
64 px), so building the clusters grows with the number of strokes, not with its square. Clusters
keep the work small: candidates are only formed inside one (§8).

### 2.2 Candidates (pass 1)

```ts
type Candidate = {
  reading: Reading;          // as today
  fit: number;               // 0..1, how well the shape fits its family
  notes: string[];           // 'sharpTip', 'spreadBend', 'parallelLegs', … for the trace
};
type Pass1Group = {strokes: string[]; candidates: Candidate[]; reason: string | null};
```

- Every family is asked for every cluster (not only the strokes left over). The shape functions in
  `domain/marks/shapes/` keep their hard limits (size, ratios) as gates and return, within them,
  a fit instead of yes/no:
  - caret: share of the turn in the tip, leg straightness, angle between the legs;
  - arc: how evenly the bend is spread, sag ratio, flatness;
  - strike: flatness, runs one way; exact mark: verticals at both ends;
  - slash: angle and length; step, sideways, circle, cross: as their tests measure today.
- A cluster's **covers**: sets of candidates that use each stroke at most once. With ≤ 4 strokes
  there are only a few.

### 2.3 Evidence from the text (pass 2)

For each candidate, `placeReading` (as today) plus what the place says:

| Evidence | Meaning |
|---|---|
| **places** | Pass 2 finds its place (gap, word, letter, line). |
| **acts alone** | It changes the text without more input: delete, exact delete, close-up, space, punctuation, paragraph break. A caret, slash or replace mark needs tagged text; in the Review without text it can't act. |
| **points the right way** | A V's tip at or just above the line it points into, a ∧'s at or just below; a V under the baseline points away from the text. A ‿ under a gap, a ⁀ over one. |
| **explains all strokes** | The cover uses every stroke of the cluster; a cover that leaves "too short" leftovers loses. |
| **sure place** | No `uncertain` note from pass 2. |

### 2.4 Overall score (Tilman: one overall rating, the direction a strong sign)

One knock-out, then one score for every cover:

- **Knock-out:** a reading that doesn't place at all can't win by itself. It stays a proposal in
  To decide.
- **Score 0..1:** the weighted sum of the evidence, each part 0..1 and graded where it can be:

| Part | Weight (start) | Graded by |
|---|---|---|
| shape fit | 0.30 | the family's fit (§2.2), averaged over the cover's readings |
| right direction | 0.30 | how far and at what angle the tip or arc sits from the line it acts on (1 at the line, 0 pointing away by more than half a line) |
| acts alone | 0.20 | 1 when every reading acts without more input; in the tag's context, text counts as input |
| explains all strokes | 0.15 | share of the cluster's strokes used by placed readings |
| sure place | 0.05 | 1 without an `uncertain` note |

**Clear winner:** the best score leads the second by at least 0.15. Otherwise the cluster goes to
To decide with its covers ranked by score.

The weights are a start, not a measurement. They live in one table in `rank.ts` and are tuned on
the device cases (§7): every change of a weight runs the whole case table, so nothing moves
unnoticed. The diagnostics show the parts of each score (§4), so every decision can still be read:
"close-up 0.82 · caret 0.41 (direction 0.00 of 0.30, acts 0.00 of 0.20)".

### 2.5 To decide with proposals

- Up to three proposals per cluster, best first, the first marked as suggested. Each shows its
  change line from #95 (`"in to" → "into"`, `"There's" → "There"`), via `decideOptions`.
- Picking one keeps it (user layer, as the chosen reading today); Drop… stays.
- The reason line names the doubt in plain words from the largest difference in the scores,
  e.g. "Close-up or caret? The caret points away from the text."

### 2.6 Tag and Select mark

`readLookBack` and `readDeclared` build the same candidates for their window or lasso. The
context differs: text is being tagged, so readings that take text **act**. The score is the same
otherwise. `pickNewestMark`'s rule (only a mark written last takes the text) stays a knock-out
before the score. An
unclear Select mark offers the readings on its card instead of `markNotClear`.

### 2.7 The same judge

One function `candidatesFor(cluster)` serves all three; `pass1.sameJudge.test.ts` checks it with
every case of `pass1.cases.ts`, as today.

## 3. Confusable pairs (beyond #104 and #105)

| Strokes | Readings | What decides |
|---|---|---|
| flat ‿ | close-up · V caret | under a gap → close-up; V under the baseline points away |
| `|-|` | exact delete · two-stroke caret + strike | all strokes explained, acts alone |
| flat arc | close-up · strike | under a gap vs over a word |
| S-shaped piece | swap piece · close-up arc · strike | swap pieces pair across words; arc at one gap |
| short slanted line | slash · caret leg · vertical of an exact mark | strike at its end → vertical; second leg → caret |
| `_|‾` | step · strike + vertical | second upright; between two lines → paragraph break |
| `<` `>` | paragraph mark · sideways caret | between two lines vs beside a word |
| small circle | number · punctuation · replace loop · letter "o" | contents, position at a caret or strike, inside handwriting |
| `+` / `×` | space cross · bracket's "+" | near a caret's tip vs left of a `[` |
| "v" in handwriting | caret · letter | away from text, inside a word of handwriting → handwriting |

Each row becomes a case table in `__tests__/marks/` with both outcomes.

## 4. Diagnostics

The trace gets one entry per cluster: `markCandidates` with each cover's kinds, the parts of its
score, the total, the winner and the margin (or "toDecide"). With the stroke points (5f899bd) a device case
can be replayed exactly: a small script turns a diagnostics file into a fixture (#42).

## 5. Steps (each a commit, `npm run check` green)

1. Shape fit: the shape functions return a fit; nothing else changes (golden unchanged). The
   timing `page.marks` is split into the logic and the measuring, so the device shows the logic's
   cost before and after.
2. Clusters and candidates in pass 1; `readMarks` returns ranked candidates; the order still
   decides (golden unchanged).
3. Pass 2 scores covers by the text (§2.4); golden changes listed in the commit.
4. To decide proposals (§2.5).
5. Tag and Select mark (§2.6).
6. Fixtures from diagnostics; the case tables of §3.

## 6. Files

- New: `domain/marks/clusters.ts`, `domain/marks/rank.ts` (covers, evidence, score, weights).
- Changed: `domain/marks/shapes/*.ts` (fit), `pass1.ts` (candidates), `pass2.ts` (resolve by
  score; the family loops become candidate builders), `decide.ts`, `toDecide.ts`, the To decide
  panel, `actions/penEditTag.ts`.
- `pass2.ts` is 781 lines: the family loops move into `rank.ts` and the builders, so no file grows
  past 1,000.

## 7. Tests

- Case tables per confusable pair (§3), both outcomes, with the parts of the score that decide.
- The device cases #104 and #105 as fixtures from their points.
- Golden pages: every change listed and checked.
- Weights: the case table and the device fixtures run on every change of `rank.ts`.
- Speed: a page with 300 handwriting strokes and 10 marks resolves faster than today (§8).

## 8. Speed

Measured on the golden pages in Node (desktop CPU, host calls mocked, so only the logic):

| Page | Strokes | Logic per page today |
|---|---|---|
| every kind of mark | 12 | about 9 ms |
| the same with 60 handwritten words | about 300 | about 220 ms |

Most of the 220 ms is the search for carets drawn in two strokes: today every pair of small strokes
on the page is tried (`findCarets`), so the work grows with the square of the strokes. The shape
fixes of #104/#105 didn't change it (same time before and after). The A5 X runs the same code
several times slower (slower CPU, Hermes without a JIT); on the device, `page.marks` (logic and
measuring together) took a median of 0.4 s per page and up to 1 s on the pages of #104/#105.

What the design changes:

- **Cheaper:** pairs are only tried inside a cluster of neighbours (§2.1), so the quadratic search
  over the page goes away. Pages with much handwriting should get faster.
- **More:** each cluster with competing readings places 2–3 candidates instead of one. Placing is
  arithmetic on lines that are already measured; the native measuring (the larger part of
  `page.marks`) is cached per textbox and not asked more often.
- **Expected:** about the same on pages with a few marks, faster on pages with much handwriting.
  Step 1 splits the timing, so the device shows it; the speed test in §7 guards it.

## 9. Quality (`QUALITY-STANDARDS.md` §9)

- Agreed with Tilman before building (open: §10).
- Reuses `placeReading`, `decideOptions`, the change line (#95) and the user layer; no second
  placing logic.
- Pure logic in `domain/marks/`, Jest tests; no host calls added; no new state beyond the chosen
  reading, which exists today.
- Risk: weights guessed at first give wrong winners; the case table, the device fixtures and To
  decide (instead of a guess when the margin is small) keep that visible and correctable.
- Risk: marks that read fine today change; the golden pages show every change.

## 10. Open questions for Tilman

1. Up to three proposals in To decide: enough?
2. Should a caret without text in the Review count as "doesn't act" (so a close-up wins), or stay a
   full reading because text may be tagged later?
3. Tag look-back: offer the choice on the tag's card too, or keep today's automatic pick there?
4. The start weights and the margin of §2.4: fine to start with, tuned on device cases?
