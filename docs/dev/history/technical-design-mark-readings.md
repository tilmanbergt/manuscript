# Technical design: marks read in context — several readings, the text decides (#106)

Some strokes can be more than one mark. Today the first family that fits takes them, and the text
is asked only afterwards. This design keeps every reading that fits the shape, lets the text
decide between them, and gives To decide real proposals when the text can't. Follows the device
cases #104 (`|-|` read as a caret) and #105 (close-up arc read as a V), whose shape fixes are
built (5f899bd); this design solves the cause behind them. Milestone 0.6.0.

**Status: proposal, not agreed.** Section 9 lists the questions for Tilman.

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
strokes ──► clusters ──► PASS 1: candidates per cluster ──► PASS 2: each candidate placed + evidence ──► rank ──► winner | To decide (proposals)
                         (shape only, with a shape fit)     (text only)
```

### 2.1 Clusters (`domain/marks/clusters.ts`, new)

Strokes that may belong to one mark: rects closer than 30 px (inflated), at most 4 strokes, in
writing order. A larger group (handwriting) is split by writing order; strokes far from every
textbox are skipped as today. Clusters keep the work small: candidates are only formed inside one.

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

### 2.4 Ranking

Covers are compared in this order; the first difference decides:

1. more strokes of the cluster in readings that **place and act**;
2. fewer strokes **left over** (not handwriting, not placed);
3. **right direction** for every reading;
4. **sure** places;
5. the higher summed **shape fit**.

An ordered list, not weights: each decision can be named in one sentence, and the tests can state
why a case goes one way.

**Clear winner:** the best cover differs from the second in steps 1–3, or by at least 0.2 of fit
in step 5. Otherwise the cluster goes to To decide with its best covers as proposals.

### 2.5 To decide with proposals

- Up to three proposals per cluster, best first, the first marked as suggested. Each shows its
  change line from #95 (`"in to" → "into"`, `"There's" → "There"`), via `decideOptions`.
- Picking one keeps it (user layer, as the chosen reading today); Drop… stays.
- The reason line names the doubt in plain words, e.g. "Close-up or caret?".

### 2.6 Tag and Select mark

`readLookBack` and `readDeclared` build the same candidates for their window or lasso. The
context differs: text is being tagged, so readings that take text **act**. Ranking is the same
otherwise. `pickNewestMark`'s tie-breaks become rules of the ranking (newest strokes first). An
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

The trace gets one entry per cluster: `markCandidates` with each cover's kinds, fit, evidence and
rank, the winner and the margin (or "toDecide"). With the stroke points (5f899bd) a device case
can be replayed exactly: a small script turns a diagnostics file into a fixture (#42).

## 5. Steps (each a commit, `npm run check` green)

1. Shape fit: the shape functions return a fit; nothing else changes (golden unchanged).
2. Clusters and candidates in pass 1; `readMarks` returns ranked candidates; the order still
   decides (golden unchanged).
3. Pass 2 ranks covers by the text (§2.4); golden changes listed in the commit.
4. To decide proposals (§2.5).
5. Tag and Select mark (§2.6).
6. Fixtures from diagnostics; the case tables of §3.

## 6. Files

- New: `domain/marks/clusters.ts`, `domain/marks/rank.ts` (covers, evidence, ranking).
- Changed: `domain/marks/shapes/*.ts` (fit), `pass1.ts` (candidates), `pass2.ts` (resolve by
  rank; the family loops become candidate builders), `decide.ts`, `toDecide.ts`, the To decide
  panel, `actions/penEditTag.ts`.
- `pass2.ts` is 781 lines: the family loops move into `rank.ts` and the builders, so no file grows
  past 1,000.

## 7. Tests

- Case tables per confusable pair (§3), both outcomes, with the reason the ranking gives.
- The device cases #104 and #105 as fixtures from their points.
- Golden pages: every change listed and checked.
- Speed: a page with 300 handwriting strokes and 10 marks resolves within today's time + 10 %.

## 8. Quality (`QUALITY-STANDARDS.md` §9)

- Agreed with Tilman before building (open: §9).
- Reuses `placeReading`, `decideOptions`, the change line (#95) and the user layer; no second
  placing logic.
- Pure logic in `domain/marks/`, Jest tests; no host calls added; no new state beyond the chosen
  reading, which exists today.
- Risk: more work per page on the A5 X; clusters of ≤ 4 strokes and gates before fits keep it
  bounded; the speed test guards it.
- Risk: marks that read fine today change; the golden pages show every change.

## 9. Open questions for Tilman

1. A clear winner is applied without asking: is the margin in §2.4 the right idea, or should
   every competing reading go to To decide at first?
2. Up to three proposals in To decide: enough?
3. Should a caret without text in the Review count as "can't act" (so a close-up wins), or stay a
   full reading because text may be tagged later?
4. Tag look-back: offer the choice on the tag's card too, or keep today's automatic pick there?
