# Technical design: Review panels say in one plain line what happens (#95)

Every panel in the Review says in one plain line what happens, in the user's words. Follows
`technical-design-replace-panel.md` (#92). Requirements as agreed with Tilman on the mockups
"Review klarer" (P1–P4 and P6; P5, the short placeholder on the page, stays as it is).

## 1. Every change says what it does (P1)

- Under the panel's title, one line: the words the change touches before and after it,
  `"words" → "wrds"`, `"big red" → "red big"` (swap), `"note book" → "notebook"` (close up),
  `"car and" → "car, and"` (punctuation), `"four five" → "four ¶ five"` (paragraph break). Replace
  keeps its explicit `"n" → "ne"` (§1 of the replace panel). No line before the change is ready.
- **One function for every kind:** `changeOutline(original, start, end, inserted)` in
  `domain/marks/kinds/common.ts`. It widens the range to whole words; a zero-length change, or one
  whose both edges fall at a gap (a whole word, a space), takes the word on each side too, so a
  deletion or an insertion shows its neighbours. Paragraph breaks show as "¶" (`showSplits`).
- **Computed in one place:** `assembleMarkerPreview` sets `ReviewChange.outline` from the range
  each ready change applies (`resolved.applied`), and from a ready swap's zones and composed text.
  No kind's resolver changes; a new kind gets its line for free.
- `changeLine` (`kinds/index.ts`) formats it: shortened in the middle past 24 characters per side;
  `removes "…"` / `adds "…"` when one side is empty (only at a text's very edge).

## 2. The unsure note in one sentence (P2)

- The panel shows `change.uncertain` as it is, without "Check the place:" in front; "Looks right"
  stays beside Adjust… and Drop….
- All unsure notes live in `UNSURE` in `domain/marks/reasons.ts` (slash near the next letter,
  caret tip between lines or inside a word, swap edge in a word, comma or apostrophe, circle not
  read), each one self-contained sentence. `place/slash.ts`, `place/point.ts`, `place/swap.ts` and
  `kinds/punct.ts` use them; the old constants `SLASH_BETWEEN_LETTERS` and `CUT_INSIDE_WORD` are gone.

## 3. Reasons in plain words (P3)

- The reasons with internal terms move into the same catalogue and are reworded: the strike's
  (`STRIKE_REASONS`: too short, too steep, turns back, not on one paragraph, over more than one
  line, words not measured, no word covered; `strikeTooLong`) and tagged text over or beside a
  paragraph (`textOverParagraph`, `textBesideParagraph`, without the textbox's number).
- **Guard:** `__tests__/marks/reviewClarity.test.ts` reads every string literal on a `reason` or
  `uncertain` line in `domain/marks/`, `punctText.ts` and `swapText.ts` (and all of `reasons.ts`)
  and fails on "marker", "rendered", "layer", "classify", "preview" or a textbox number. A new
  reason anywhere is checked without being registered.

## 4. To decide's actions in groups (P4)

- `domain/marks/decideActions.ts`: `decideActionGroups(offer)` returns the groups "Put it in the
  text" (Here, Adjust…, Insert right here, Select mark ›, ‹ Paragraph above, Paragraph below ›),
  "Keep it beside the text" (Comment, Image) and the last row (Ignore, Drop… / Remove strokes…).
  Captions show only when two groups offer a choice (text without a mark); otherwise the rows stay
  without captions. Labels are in `DECIDE_ACTION_LABEL`.
- `DecidePanel` renders the groups and maps each action id to its handler; which actions an item
  has is decided in the domain and tested there.

## 5. "Read 2 more pages ›" (P6)

- The top line's link names what it reads: `Read ${plural(n, 'more page')} ›`.

## Files

`domain/marks/kinds/common.ts`, `kinds/index.ts`, `assemble.ts`, `reasons.ts`, `decideActions.ts`
(new), `place/strike.ts`, `place/here.ts`, `place/slash.ts`, `place/point.ts`, `place/swap.ts`,
`shapes/strike.ts`, `kinds/punct.ts`, `markerTypes.ts`, `markHelp.ts`;
`screens/manuscript/review/panel/ChangePanel.tsx`, `DecidePanel.tsx`, `ReviewTab.tsx`.

## Test plan

- Jest: `changeOutline` for a letter, whole words, a gap and a paragraph break; the reason guard;
  the action groups for each kind of item; the golden pages record every change's line (`says`).
- Device: the steps in #95.

## Quality

Pure logic in `domain/` with tests; the panels only render. One outline function and one place
that sets it instead of one per kind; one catalogue for the user's texts with a test that covers
reasons written anywhere. No new dependency; new file well under the size limit.

## As built

As designed above.
