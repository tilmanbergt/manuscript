# Technical design: type into the note with a keyboard (#129)

Refs #129. Requirements and screens agreed with Tilman, milestone 0.6.0. Builds on the note model (#124,
`feature/note-model`). Screens: <https://claude.ai/artifact/2JYvDWRpXVnZQFzST3svcD>.

## 1. Requirements as decided

- R1 Typing starts in a paragraph (cursor at its end), right under a heading, under a page's last
  paragraph, or on an empty page. Enter starts a new paragraph; a line with `#` to `###` becomes a heading.
- R2 It waits for open edits on the start or below it on the page. Edits above don't matter. A
  comment in the margin doesn't block and stays; handwriting where the text would go blocks.
- R3 What no longer fits goes to a new page right after this one. The pages after it stay as they
  are. The new page may stay half empty; typing on a full page again adds another one.
- R4 Apply or Discard, nothing else: no drafts, no preview step. Discard asks when something was typed.
- R5 Shown: the section on top, only the last sentence of the paragraph before ("… " before it), the
  paragraph typed in, the start of what comes next at the bottom with its page. No word count. The text stands still; the sheet turns once when it is full.
- R6 When NOTE refuses the text, the typing screen returns with the words in it.

Not included: a whole section as running text, a lasso shortcut, the Review by keyboard, shortcuts
of our own (React Native doesn't report hardware keys on Android).

## 2. What is reused

| Need | Used as it is |
|---|---|
| Write, backup when switched on, take back | `commitChange`, `noteWriter` through a `NoteEdit` |
| Insert a page, renumber, titles and links | `NoteEdit.insert`, `withStaleTitles`, `own.pages` |
| Where a block goes, headings kept with their text | `blockStacking.placeNext`, `keepWithNextHeight` |
| Look of new text, `##` to heading style | `newTextboxStyle`, `styleForLevel` |
| A paragraph longer than a page | `fitText`, `pieceTag` (Clean up layout) |
| Small stray marks | `looseHandwriting` |
| Linked files follow, outline and Review follow | the events of `changeNote` |
| Screen, buttons, messages | `ScreenFrame`, `TextLink`, `PillButton`, status line |

Shared code that changes, so that nothing is copied:

- `editOn` gets `place(block, …)`: a textbox stays with a new rect, or is written on another page
  with its style and tag and removed from the old one. The outline has this inline today and uses it, too.
- `editOn` can limit which textboxes take over a NOTE title of the user, so typing doesn't touch
  titles above the start.
- `looseHandwriting` can look at one part of the page only.
- The text area of a page with its error message moves from the thinking pages' planner to `pageCheck.ts`.
- A `NoteChange` can be marked `returned`; the `failed` event names the changes taken back. "Try
  again" leaves out the ones that go back to their own screen.
- A result can name a page to show ("Show page 5").

The marks' own rule for pushing paragraphs down (`planReflow`) stays as it is: it knows no page end.

## 3. Logic

### 3.1 Start (`domain/typingStart.ts`, pure)

`TypingStart` is `in` a block, `after` a block, or a `page` without text. The module also gives the
surroundings the screen shows and the first edit in the way, with its sign to open. A protected
placeholder, a heading and a file name can only be typed after; the set-aside divider offers nothing.

### 3.2 Text to paragraphs (`domain/typedText.ts`, pure)

Enter means a new paragraph, but a textbox can hold line breaks of its own (a list, a poem). These are
followed through every change and stay inside their paragraph; without this, adding one word to a
list would break it into separate textboxes. Empty lines are left out.

### 3.3 Plan (`domain/note/plans/typing.ts`, pure)

- The paragraph typed in keeps its textbox, so its status, thinking pages and place in a linked file
  stay. New paragraphs are textboxes without a tag; a linked file gets them as new text. An emptied
  paragraph is removed.
- Below the start, only textboxes in the same column move. Each stays where it is unless the text
  above needs the room, then it moves down with its old gap (at most 120). Nothing moves up.
  Textboxes side by side move as one row.
- The page ends at the bottom margin, or lower where text already stands lower. From the first block
  that no longer fits, everything goes to new pages. A heading doesn't stay behind alone.

### 3.4 Action (`actions/typing.ts`)

Three thin functions on the note as shown: whether something is in the way, where the text would go
(for the line at the bottom), and the `NoteChange` for Apply.

## 4. Screen

### 4.1 Files

- `screens/manuscript/typing/useTyping.ts`: the open typing and the words that came back.
- `screens/manuscript/typing/TypingScreen.tsx`: a sub-screen of the card like Import. Discard and Apply
  are in the header; the next text is in the footer. The screen stays above the keyboard (§11).
- `ui/TypingSheet.tsx`: the field and its sheets.
- `domain/typingSheet.ts`: which line is on top (pure).
- `ParagraphPanel` gets "Type from here ›" or "Type below ›", or what it waits for; `PageBody` gets a
  place under the last paragraph for "Type here ›".

### 4.2 The field and the sheet

One plain Android text field, as in the typing test that was fast enough. React does not hold the text
(uncontrolled field), so a key redraws nothing else. The field is about as high as its text and is moved
under a window by whole lines, because no screen may scroll. The cursor's line comes from the text's
height while typing at the end, else from a hidden copy laid out after a short pause.

A plain field has one text style and no space between paragraphs (D1).

The line at the bottom ("moves to a new page 5") is found with the real plan after a pause of about a
second, never per key.

## 5. State

| State | Owner | Lifetime |
|---|---|---|
| Text being typed | `TypingScreen` (ref) | until Apply or Discard |
| Open typing, words that came back | `useTyping` in the card | while the card is open |
| Text on its way to the note | the change in `changeNote` | until written, else back to `useTyping` |

Nothing is stored. A crash or an empty battery loses what was typed since the last Apply (accepted with R4).

## 6. Deviation from the policy

`DEVELOPMENT-POLICY.md` §2 asks for a preview before every change. Here the typing screen itself is
the preview: it shows the text, and the line at the bottom names a new page. The policy says so.

## 7. Tests

- Jest, pure: own line breaks through typing, deleting and pasting; paragraphs; sheet turns; start and
  surroundings; what is in the way (above, on, below, comment); the plan (grows, pushes, new page, two
  new pages, heading kept with its text, textboxes side by side, titles, tags, long paragraph).
- Jest on the note in memory: Apply with and without a new page, a linked file, NOTE refusing each step.
- Screen tests: open from a paragraph, a heading, an empty page; Discard asks; the words come back.
- Only on the device: speed with several pages, cursor and sheet, on-screen keyboard. Steps in #129.

## 8. Quality (`QUALITY-STANDARDS.md` §9)

- Agreed: requirements, screens and D1.
- Reuse: §2. New is only what typing needs: its text, its sheet, its plan.
- UI: from `src/ui/`; one new element, `TypingSheet`.
- Layers: pure logic in `domain/`, one thin action, one hook; every new file well below 1,000 lines.
- State: §5. Failures: refused writes give the words back; a plan that can't be made says why, in the typing screen.
- Side effects: changes to shared code (§2) are covered by the recordings of the note's changes.
- P0: old text is removed only once the new one is on the page (`noteWriter`).
- Host calls: none per key; Apply reads and writes only this page and the new ones.

## 9. Decision and risk

- **D1 How text looks while typing: A.** The screens show space between paragraphs and headings in bold.
  - A (chosen by Tilman): one plain field. Every paragraph starts on a new line without space between, and
    a heading reads `## The first steps` in normal type until Apply. Small and fast.
  - B: a field per paragraph, as drawn. The cursor, Enter, Backspace and selections would have to
    work across fields. Much more code, slower, and a selection can't span two paragraphs.
- **Risk:** the sheet moves the field itself. If the cursor's line is not found reliably on the
  device, the way back is Android's own scrolling inside the field, which moves line by line.

## 10. As built

As designed, with these details:

- "Type here ›" under the last paragraph opens that paragraph's panel when something is in the way: the
  reason and the link to the edit stand there, not on the page.
- Handwriting in the way is looked for on the tap, because it needs the page's elements.
- The section on top changes to a heading typed meanwhile once that heading is above the sheet.
- When both a new page and following pages exist, the line at the bottom says "Next on page 6 · a new
  page 5 comes before it"; without following text "Continues on a new page 5".
- Apply is off until something was changed; under a heading or on an empty page until there are words.
- After the first device test (Tilman): the grey paragraphs above the field looked editable on e-ink and took the
  focus away. Only the last sentence before is shown now, small and above a line of its own.
- Fast typing lagged there. Per key React Native copies the whole text, sends it to JS and lays the screen out
  again; that can't be left out with its field. Our own work per key is down to a minimum: no timers per
  key, no looking for the cursor while the last line is in sight, a field that is only as high as its text and grows
  four lines at a time, no spell check (so the on-screen keyboard offers no suggestions here).
- `utils/typingPace.ts` times how long the screen takes to answer while typing. If `typing.fast` is much slower
  than `typing.slow` in the problem report, work piles up between key and screen: in the bridge or in drawing the
  field. If both are fast, the display is the limit.
- On Android 8.0 and 8.1 React Native draws every text field through a software layer (`ReactEditText`, a workaround
  for an Android crash), so each change redraws the whole field and costs more the higher it is. Android doesn't
  draw such a layer when it is larger than the screen, so text may turn invisible from about 40 lines in the field.
  Read in the sources, not seen on the device yet.
- Several texts can be on their way to the note. If NOTE refuses them, their typing screens come back one
  after the other.

Not verifiable without the device: the field's own scrolling when much text is pasted at once, the cursor's line
from the text layout, and the on-screen keyboard's height.

## 11. Bluetooth keyboard: free lower edge and y/z (#130, #131)

Agreed with Tilman after the second device test.

**Free lower edge (#130).** With a Bluetooth keyboard the Supernote sometimes shows a bar over the lower edge,
on top of the line that says what comes next. React Native reports a keyboard only when it is higher than
60 dp. So `ScreenFrame` with `aboveKeyboard` always keeps 60 dp free under the footer, and more when
something higher is reported (`ui/useKeyboardClearance.ts`). The screen shrinks as a whole; `TypingSheet` only
knows its own height, so nothing is taken off twice. Price: one or two lines of text less.

**y and z (#131).** A switch in Settings → Advanced (the former Calibration tab), off by default, stored as
`keyboard.swapYAndZ`. React Native doesn't report hardware keys, and a letter already in the text doesn't say
which keyboard it came from, so the swap is native: `HardwareKeysModule.kt` sets a key listener on the field that
has the focus and hands it the other key. Only keys of a real device are exchanged. With Ctrl the
shortcut of the other key runs. `ui/TextField.tsx` sets this on every focus, so the setting counts at once.

- Alternatives: exchanging letters in the text after the fact (fails for pasted text and the on-screen
  keyboard); a German layout in Android's settings (changes all keys, also outside Manuscript).
- State: the setting in `settings.json`; the listener lives with the field.
- Failures: without the native module, or when the field is gone, the letters stay as they are and a
  warning is logged.
- Jest: the free height with and without a keyboard, the setting, the call on focus. Only on the device: the bar's
  height, and whether the Supernote's keyboard app leaves the keys to the field. If it writes the
  letters itself, the listener never sees them.
