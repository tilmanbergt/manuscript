# Technical design: smaller number circles, placed clear of the text; your own circle anywhere near

Status: agreed (Tilman, 2026-12-03). Built on `feature/fonts-layout`.

## 1. Requirements as decided (Tilman, 2026-12-03)

1. **Smaller:** every number circle the plugin draws and its number are smaller: about 32 px
   (was 48) and font size 20 (was 28). This covers the ring at a mark, the circle with the number
   or "?" beside tagged text, the comment's bubble (with its "C") and the caret's number. Signs
   already on pages stay as they are.
2. **Placed clear of the text:** the plugin's ring at a mark sits with its **centre at the height
   of the mark's top end**, just **right of it, not touching it**:
   - a slash: its top end;
   - a strike with a short line at each end (exact bounds) chosen with Select mark: the right
     line's top end;
   - a plain strike chosen with Select mark: half a ring above the strike (the ring's bottom at
     the strike's height), right of its end, so it touches neither the strike nor the line;
   - a caret: its number keeps its place in the middle of the opening and gets a ring too, so every
     number looks the same (if that makes carets worse on the device, back to the number alone).
3. **Your own circle anywhere near:** a round stroke written **directly after** the mark (the next
   stroke) and **near it** is the mark's number circle, wherever it is: above, beside or below. A
   circle drawn before the mark doesn't count. Sizes as today (16–110 px). This holds for the slash and for the strike with a short line at each end. A circle that
   isn't recognized no longer makes the whole mark fail.
4. Same fix in all three places a mark is read: when text is tagged (look-back), in Select mark,
   and when the review reads the page.

## 2. What is there

- **Sizes** (`domain/penEditTags.ts`): `BADGE_SIZE_PX = 48`, `PEN_EDIT_NUMBER_FONT_SIZE = 28`;
  the number textbox is placed by `badgeTextRect` with `DIGIT_WIDTH_PX = 16`,
  `NUMBER_BOX_HEIGHT = 40` and NOTE's text offset measured at size 28
  (`NUMBER_TEXT_OFFSET_X = 12`, `_Y = 4`). `looksLikePenEditNumber` accepts sizes up to 30.
- **The ring at a mark** (`actions/penEditTag.ts` `markBadges`):
  - slash: `markBadgeRect` — a 48 px ring centred **above** the slash, its bottom touching the
    slash's top: it reaches into the line above;
  - caret: the number alone between the legs (`caretNumberCenter`);
  - loop after a strike, or the user's own circle: the number inside it;
  - anything else (a strike chosen with Select mark, with or without short lines): a ring
    **right of the strike's end at its height**: on the next word.
- **Beside tagged text** (`snippetBadgeRect`, `snippetSign`): a 48 px circle left of the
  handwriting with the number or "?"; a comment's bubble with "C" from the same box; an image's
  frame.
- **The user's own circle:**
  - slash (`pass1.ts` `numberCircleAt`, used by `readSlash`, `readDeclared`,
    `readLookBackReplace`): only a loop-sized stroke (16–110 px, roundish) **at the slash's top
    point** (above it, or right of it at about that height) — `isReplaceLoopRect` with a point as
    the "strike";
  - strike with a short line at each end (`circleForVerticals`, also in `pass2.ts`): a loop after
    the strike, or a circle at the **right line's top point**;
  - caret: an empty circle in its opening written after it (`emptyCircleOf`); a filled one is
    punctuation.
- **Why the whole mark fails:** right after tagging, `readLookBackReplace` takes a slash only when
  it is the newest stroke, or when the newest stroke is *its recognized* circle. A circle beside
  the slash's middle, left of it or below it isn't recognized, so it is the newest stroke and no
  slash: "No mark found".

## 3. Design

### 3.1 Sizes — `domain/penEditTags.ts`

| Constant | Was | New |
|---|---|---|
| `BADGE_SIZE_PX` | 48 | 32 |
| `PEN_EDIT_NUMBER_FONT_SIZE` | 28 | 20 |
| `DIGIT_WIDTH_PX` | 16 | 11 |
| `NUMBER_BOX_HEIGHT` | 40 | 30 |
| `NUMBER_TEXT_OFFSET_X` / `_Y` | 12 / 4 | 9 / 3 (scaled; checked on the device, §6 Q2) |

`PEN_EDIT_NUMBER_MAX_FONT_SIZE` stays 30, so old and new numbers are both recognized. The
bubble and the frame are drawn from the same box and shrink with it.

### 3.2 Ring placement — `domain/penEditTags.ts` `ringBesideTop` (new, pure)

```ts
/**
 * A ring of `size` with its centre at `centerY`, its left edge `gap` px right of the mark's span
 * there (`right`); mirrored left of `left` when it would leave the page.
 */
export function ringBeside(mark: {centerY: number; left: number; right: number}, size: number, pageWidth: number, gap = 4): Rect;
```

- `markBadges` (`actions/penEditTag.ts`):
  - slash → centre at the slash's top; its span there is the slash line between its top and the
    point half a ring lower, so a slash leaning right is cleared;
  - strike with short lines (Select mark, no circle) → centre at the right line's top, its span
    the line's rect;
  - plain strike (Select mark) → centre half a ring above the strike's middle height, right of
    its end;
  - caret → a ring centred where its number is today (`caretNumberCenter`);
  - loop, own circle → unchanged (number only, now in the smaller font).
- `markBadgeRect` goes (its only caller was the slash).

### 3.3 The user's circle — `domain/marks/shapes/numberCircle.ts` (new, pure)

```ts
/** A stroke that can be a number circle: not a straight line, 16–110 px (as a loop), roundish (shorter side ≥ 45 %). */
export function isNumberCircleShape(stroke: MarkStroke): boolean;
/**
 * The mark's number circle among the candidates: the next stroke after the mark's newest one
 * (lowest numInPage above it), number-circle-shaped, and near the mark: its rect within
 * max(24 px, its own size) of the mark's rect on every side. Null when there is none.
 */
export function numberCircleAfter(mark: MarkStroke[], candidates: MarkStroke[]): MarkStroke | null;
```

- **Slash:** `numberCircleAt` is replaced by `numberCircleAfter([slash], …)` in `readSlash`,
  `readDeclared` and `readLookBackReplace`. In the look-back the existing condition stays:
  the slash is the newest stroke, or the newest is its circle — which now is any circle that
  `numberCircleAfter` accepts.
- **Strike with a short line at each end:** `circleForVerticals` keeps the loop after the strike;
  the circle at the right line's top becomes `numberCircleAfter([strike, ...verticals], …)` (the
  newest of the three strokes counts). Used by pass 1, the look-back and pass 2 alike.
- **Caret:** unchanged — its circle goes in the opening, because a filled one there is
  punctuation.
- Why "directly after" is safe: the stroke order says the circle belongs to the mark, so its
  place can be free; a stroke written later (another mark, a letter) is never taken. The tagged
  text itself is lassoed and isn't among the candidates.
- The number goes into the user's circle as today (`reading.numberPlace`, `badgeNumberRect`).

## 4. Files

| File | Change |
|---|---|
| `src/domain/penEditTags.ts` | sizes (§3.1); `ringBesideTop`; `markBadgeRect` removed |
| `src/domain/marks/shapes/numberCircle.ts` | new: `isNumberCircleShape`, `numberCircleAfter` |
| `src/domain/marks/pass1.ts` | `numberCircleAt` → `numberCircleAfter`; `circleForVerticals` uses it |
| `src/actions/penEditTag.ts` | `markBadges` places rings with `ringBesideTop` |
| `src/domain/markHelp.ts`, help pictures | only if a text names the circle's place ("above the slash") |
| Docs | CHANGELOG (Changed), `design-overview.md` if it names sizes, this design's As built |

## 5. Tests (Jest)

- `numberCircle.test.ts`: written directly after and near → taken (above, right, left, below the
  slash); written two strokes later → not; too far → not; too big, too small, a straight line, a
  long flat stroke → not.
- `pass1` / look-back (`penEditPairing`/`marks` tests): a slash with a circle beside its middle,
  left of it and below it is a slash with `numberPlace`; the old cases (circle above, right of
  the top) still are; a slash followed by an unrelated stroke still reads as no mark. A strike
  with short lines and a circle right of the right line's middle is an exact replace.
- `penEditTags` tests: `ringBesideTop` — centre at the top's height, left edge 4 px right of the
  rightmost point near the top, mirrored at the page's right edge; new sizes in `badgeTextRect`.
- Golden mark tests unchanged (no ring placement in them) or updated where they pin a ring rect.

## 6. Open points

Decided (Tilman, 2026-12-03):

- Plain strike: half a ring above, right of its end (§1).
- The number's offset in its textbox at size 20 is scaled from size 28; checked on the device.
- Caret: reading unchanged (its own circle in the opening, filled = punctuation); the plugin's
  number gets a ring in the middle of the opening. If that touches the legs too often, back to the
  number alone.
- Your circle: sizes as today; "near" = within max(24 px, its size); only the stroke right after
  the mark. Ring size 32 / font 20 to be judged on the device.

## 7. Device test

1. Slash through one letter, then tag text: the ring's centre at the height of the slash's top, a
   little right of it, not touching it; ring and number visibly smaller; the line above untouched.
2. Slash, then your own circle beside its middle (and once left, once below), then tag text: the
   mark is found, the number goes into your circle.
3. Strike with a short line at each end, a circle right of the right line's middle, tag text:
   exact replace, number in your circle.
4. Select mark on a strike with short lines (no circle): ring right of the right line's top.
5. Tagged text without a mark: the smaller circle with "?" left of it; a comment's bubble with
   "C" is smaller too.
6. Old pages with large circles still review and apply as before.

## 8. As built

- Sizes and `ringBeside` in `penEditTags.ts` as designed; `markBadgeRect` is gone. Where the sign at
  a mark goes is one pure function, `domain/marks/markSign.ts` `markSign(reading, size, pageWidth)`
  (tests: `__tests__/marks/markSign.test.ts`); `penEditTag.ts` `markBadges` only turns it into a
  ring and a number box. A slash's span near its top is the line between its top and the point
  half a ring lower.
- `numberCircleAfter` takes the next stroke among the candidates (lowest `numInPage` above the
  mark's newest), so in the review a stroke already read as another mark is skipped. It replaces
  the old circle-at-the-top test for the slash (`readSlash`, `readDeclared`, the look-back) and the
  circle at the right vertical's top (`circleForVerticals`, pass 1 and pass 2); `anchorRect` is
  gone.
- The help's "Keep in mind" lines for the slash and the strike with short lines say the circle can
  be anywhere near, drawn right after the mark.

## 9. Addendum: a strike as the last mark; sizes after the first device test (Tilman, 2026-12-03)

**Requirements.**
1. **A strike drawn last is a replace mark:** when text is tagged, a plain strike, or a strike with
   a short line at each end, that is the last thing drawn before the tag counts as the mark —
   whole words for the plain strike, exactly between the lines for the other. The plugin draws its
   ring (a circle the user drew right after the strike holds the number instead). A strike with
   something drawn after it stays a delete; without tagged text both stay deletes in the review.
   Select mark takes a strike with short lines and no circle as an exact replacement too.
2. **Plain strike's ring:** its centre **¾ of a ring** above the strike's middle height (was ½),
   right of its end. Slash and short-lines rings unchanged.
3. **The sign beside tagged text** (the circle with the number or "?", the comment's bubble with
   "C"): **40 px, number size 24**, half way between the first sizes (48 / 28) and the rings at
   marks (32 / 20), which stay.

**Design.**
- `pass1.ts` `readLookBackReplace`, newest strike first: with two short lines and a circle →
  `replaceVerticals` (as now); with two short lines, no circle, and the mark's newest stroke the
  window's newest → `replaceVerticals` without a number place; with a loop → `replaceLoop` (as
  now); a plain strike that is the window's newest stroke → `strike`, or with the user's circle
  written right after it (`numberCircleAfter`, the circle the window's newest) → `replaceLoop`
  with that circle as its loop. `replaceVerticalsReading`'s circle becomes optional;
  `storedMarkOf` already stores it without `numberRect`, and the stored mark reads back as an
  exact strike with verticals, which pass 2 already places exactly (§13.1 Q2 of the mark dialogue).
- `readDeclared`: a strike with two short lines and no circle → `replaceVerticals` without a
  number place (was: refused with `VERTICALS_NO_TEXT_REASON`, which goes).
- `markSign`: `replaceVerticals` without a number place gets the ring at the right line's top; a
  plain strike's ring centre at `middle − ¾ size`.
- Sizes (`penEditTags.ts`): `SNIPPET_BADGE_SIZE_PX = 40`, `SNIPPET_NUMBER_FONT_SIZE = 24`;
  `badgeTextRect` scales its digit width, box height and NOTE's text offset with the font size;
  the number textbox's font size goes by its role (`snippetnum` 24, `marknum` 20);
  `setSnippetNumber` keeps the size of the number already on the page.
- Help: the strike's and the short lines' "Keep in mind" say: strike, then tag the new text right
  away to replace.

**Tests.** Look-back: a plain strike newest → `strike`; with a stroke after it → nothing; with its
circle right after it → `replaceLoop` with the circle; short lines newest, no circle →
`replaceVerticals` without number place, stored as exact; short lines with a stroke after → no
mark (as before). Select mark: short lines without circle → `replaceVerticals`. `markSign`: plain
strike ¾; short lines without circle. `badgeTextRect` at 24.

**As built (§9).** As designed, plus: a number circle whose points were read must be closed (its
ends within half its size of each other), so a letter written right after a strike isn't taken for
its circle; the look-back reads the points of a circle-sized newest stroke for that
(`lookBackPointsWanted`). A plain strike with a vertical drawn across it afterwards isn't drawn
last, so it stays a delete. `VERTICALS_NO_TEXT_REASON` is gone. The help's Replace entry says the
circle is optional.

## 10. Addendum: the sign by the handwriting; a tagging step log (Tilman, 2026-12-03)

**Finding (device, page 5 of the demo note).** The sign beside tagged handwriting stood 12–55 px
left of the first stroke: it was placed 8 px left of the lasso's rectangle, which NOTE reports
starting 4–47 px left of the writing, however the lasso was drawn. Its height was right.

**Sign by the handwriting.** `penEditTags.ts` `handwritingBounds(strokeRects, lassoRect)`: the
union of the tagged strokes' rects (empty ones left out; the lasso's rect when none);
`writeSidemark` places the sign with `snippetBadgeRect(handwritingBounds(…))`. The entry keeps the
lasso's rect as `rect`, as before.

**Tagging step log.** NOTE crashed while tagging with the short-lines replacement; the plugin's
error ring is in memory and is lost with it. Requirements: one line per step of the three lasso
actions that write onto the page (tagging, Select mark, Comment or Image), on disk before each call
to NOTE; no text; small; included in every Write Diagnostic Data; on by default, a switch in
Settings → Diagnostics; kept in the product.

- `domain/tagStepLog.ts` (pure): the line (`at`, `action`, `id`, `step`, `t` ms since the start,
  `data`), the newest lines of a file, reading lines back (a line cut by a crash kept as text).
- `storage/tagStepLogFile.ts`: `tag-steps.jsonl` in the plugin folder; `appendTagStepLine`
  (awaited, never throws), `trimTagStepLog` (past 120 KB, back to the newest 400 lines, when an
  action starts), `readTagStepLines`.
- `actions/tagStepLog.ts` `startTagLog(action, id)`: a `TagLog` that writes and waits; a no-op
  when switched off (`settings.diagnostics.logTagSteps`, default true).
- Steps: `start`, `lasso.read`, `lasso.done` (page, strokes, lasso rect), `lookBack.read`,
  `lookBack.done` (mark kind, strokes, own circle, number, ring), `settle`, `strokes.tag`,
  `strokes.tagged`, `index.write` (kind, number, sign rect), `insert` (rings, numbers with their
  rects and texts), `insert.retry`, `insert.failed`, `save`, `placed` (placed, saved, retried,
  error, times), `end` (outcome). Select mark adds `number.set`. `insertTagElements` takes an
  `onStep` hook for its insert, retry and save.
- Write Diagnostic Data: `tagSteps: {enabled, lines}`, the newest 300 lines.
- PRIVACY (the file), README (Support), design overview, CHANGELOG.
