# Technical design: the replace panel and the slash's place (#92, #93)

The Review's panel for a replaced letter or word says plainly what changes, and a slash drawn at
a natural slant no longer asks to check the place. Requirements as agreed with Tilman in the
project thread on a device report (slash through the "n" of "on", tagged text "ne"): the panel
read "Replace letter 1", the replaced letter only showed under Adjust, punctuation picks came up
for "ne", and "The slash is slanted: check the letter." although the letter was right.

## 1. Old → new under the title (#92)

- A replacement whose tagged text is read shows one line under the title: `"n" → "ne"` for a
  letter, `"big" → "large"` for a word or range. Each side keeps at most 24 characters, cut in the
  middle with "…"; spaces and line breaks show as one space.
- Before the text is read (or with no text) there is no line; the page's placeholder says enough.
- `resolveTextRange` (`domain/marks/kinds/textRange.ts`) keeps the original text of the range
  after the nudges as `ReviewChange.replacedText`; `changeLine` (`domain/marks/kinds/index.ts`)
  formats the line. Only `replace` has one: delete, insert and the marks show their result on the
  page.

## 2. The number as the page's circle (#92)

- The number in "Replace letter 1" is the tagged text's number (its circle on the note), not a
  count of letters or edits. The panel title shows that circle in front of the name ("① Replace
  letter"), drawn by `ui/MarkSign` like the margin sign; "?" and the pin for text without a number.
- `KindInfo.label` is split into `name` (without number) and `numbered`. `changeLabel` keeps the
  one-line form ("Replace 2") for To decide, Drop's question and the diagnostics; `changeTitle`
  gives the panel's sign and name.

## 3. Punctuation picks only when they fit (#92)

- The picks `, ; . : ' - ?` show for tagged text that may be misread punctuation: one character,
  or two that hold anything other than a letter or digit ("i.", ",,"). "ne", "äu" or "12" get
  none. Punctuation circles keep their picks as before.
- `mayBePunctuation` in `domain/punctText.ts`; `ChangePanel` uses it in place of the length test.

## 4. The slash's letter and when it is unsure (#93)

- The letter is where the slash crosses the small letters' middle (`letterZone(...).mid`, as the
  swap pieces use it), not the middle of the line's band, which lies above the letters: a slanted
  slash drawn through a letter's body was read up to a letter to the right.
- Uncertain only when that point lies within a quarter character of the edge between two letters
  of the word (`SLASH_EDGE_CHARS`); a word's outer edges have no neighbour to mix up. The width of
  the stroke no longer counts. Message: "The slash is close to the next letter."

## Files

`domain/marks/kinds/index.ts`, `kinds/textRange.ts`, `markerTypes.ts`, `punctText.ts`,
`marks/place/slash.ts`, `screens/manuscript/review/panel/ChangePanel.tsx`; tests in
`__tests__/marks/kinds.test.ts`, `__tests__/marks/pass2.place.test.ts`,
`__tests__/domain/fineMarks.test.ts` and the golden pages `slashes`, `slash-flat-linked`.

## Test plan

- Jest: title and line for a letter, a long word and text not yet read; the picks predicate;
  slashes at 35° and 60° through a letter's middle are sure, one close to a letter edge is not,
  one at a word's own edge is sure; the goldens lose their "slanted" warnings, letters unchanged.
- Device: the steps in #92 and #93.

## Quality

Pure logic in `domain/` with tests; the panel only renders what it is given. No new file over
the size limit, no new dependency. The x-height middle reuses `letterZone` rather than a second
estimate.

## As built

As designed above.
