# Technical design: short buttons at the bottom, messages in their own line (#128)

Refs #128. Requirements and screens agreed with Tilman. Built on `feature/note-model` (#124); what
differs from this design is in §10.

![Today and proposed](images/bottom-strip-mockup.png)

## 0. Agreed

- The bottom row holds the page buttons on the left and one or two short buttons on the right.
- Messages stand in a line above the row, only while there is something to say, over the lower
  edge of the page: the text never moves for them. Results go by themselves, errors stay.
- Messages are fewer and shorter.
- "Also update" moves to the Files tab as a setting for all notes, on by default.

## 1. Today

`ui/ScreenFrame.tsx` puts everything in one flex row: `footerStart` (the Review's
`ReviewNavBar`), the status text, its link and ×, `accessory` ("Apply All Edits", "Also update
<file>") and the primary button. Only the status text has `flex: 1`; nothing else shrinks. Redrawn
at the A5 X's 994 dp with a linked file "River essay.txt":

| Situation | Room for the message | Primary button |
|---|---|---|
| Edits here and elsewhere, a result to show | 0 dp | just fits |
| Edits only on other pages | 0 dp | 38 dp too far right, cut off |
| Linked file differs, an error to show | 61 dp | 391 dp wide |

The long labels are made in `ManuscriptScreen.tsx` (`primary`, `updateLabel`, `outlinePrimary`),
`ImportScreen.tsx` and `TextboxToolsScreen.tsx`.

A message is put away by comparing its text (`dismissed`, `shownText` in `ManuscriptScreen`), so
the state it came from keeps it. That state can then say it again in another combination
("… applied. Essay.txt updated." → "Essay.txt updated."). This change needs messages that go by
themselves, so it fixes that too (§3.3).

## 2. The buttons

A new pure module `domain/footerButtons.ts` decides which buttons the Manuscript card shows and
what they are called. It takes plain facts (tab, ready pages, page shown, files to write, plan and
blockers, busy) and returns `{primary, secondary}`, each with a `kind`, `label`, `busyLabel` and
`spoken` (the accessibility label with the details). `ManuscriptScreen` maps each `kind` to what it
does and to `disabled`. This replaces the nested conditions there and makes the labels testable.

| Today | Label | Spoken |
|---|---|---|
| Apply page 4 | Apply page | Apply page 4 |
| Apply All Edits | Apply all | Apply all 9 edits |
| Next page with edits: 12 › | Next edits | Next page with edits: 12 |
| Update Essay.txt · 3 changed blocks, Create …, Update index.txt | Update file | Update Essay.txt, 3 changed blocks |
| Update 2 files | Update files | Update 2 files |
| Review page 3 first | Go to page 3 | Go to page 3, which has edits waiting |
| Apply clean up, Apply 5 changes, Apply 3 edits | Apply | as today |
| Writing the files… | Writing… | |

- Order and conditions stay as they are; only the names change.
- "Apply all" becomes an outlined `PillButton` left of the primary one.
- Other screens: "Import" also for a folder, "Done" for "Back to Manuscript", "Apply" for
  "Apply <action>" and "Choose an action" (greyed; the chosen action is marked in the list and the
  body says "Choose an action to see its result"). Unchanged: Add, Export DOCX, Download, Cancel,
  Try again, Ask again, Close, Done.
- **Rule: at most 14 characters, no file names, and no numbers except a page to go to.** A test
  holds every label of `footerButtons.ts` to it.

In `ScreenFrame`, `accessory` goes (nothing uses it any more) and `secondary?: FrameButton`
comes; `FramePrimary` gets `accessibilityLabel`. The nav bar and both buttons keep their size; the text
between them has `flex: 1, minWidth: 0` and one line. The widest case (nav bar, Apply all,
Go to page n) needs about 720 dp.

## 3. The messages

### 3.1 Kinds

`FrameStatus.kind` says what a message is, and with it where it stands and how long:

| Kind | Example | Where | Goes |
|---|---|---|---|
| `progress` | Saving…, Reading page 5…, Exporting… | in the row, one line | when the work is done |
| `hint` | Nothing changes until you tap Import. | in the row (sub-screens have no nav bar) | with the screen's state |
| `result` | 3 changes applied. Essay.txt updated. | status line | after 8 s, on ×, on a page turn |
| `notice` | Essay.txt: 3 changed blocks. / Page 3 has 2 edits waiting. | status line | on ×, on a page turn, or when it no longer holds |
| `error` | NOTE did not keep the new text. | status line, bold | on × or its action only |

Progress stays in the row on purpose: "Saving…" comes after every change, and a line that opens
and closes each time would mean two more redraws of the page's lower edge on e-ink.

`kind` becomes required, so the type check finds every one of today's callers. `useBusyAction`
sets `progress` for its own texts and `error` for failures; its owners set `result`.

### 3.2 The status line

New `ui/StatusLine.tsx`, drawn by `ScreenFrame` as the last child of the body, so it lies over
the content and nothing below it is measured again:

- `position: 'absolute'`, left 0, bottom 0, white, a 1 dp line on top, `minHeight` 52,
  `FONT.medium`, up to four lines; the action as a `TextLink`, × with a 44 dp target.
- `right`: 0, or the width of an open panel. The Review's panel has its ‹ › at the bottom, and
  they must stay in reach. `ReviewTab` reports the width through `onPanelWidth(width | 0)`,
  the same way it reports `onBlockedChange`; `ManuscriptScreen` hands it on as `statusInset`.
- `accessibilityLiveRegion="polite"`, as the text has today.
- For a `result`, a timer of 8 s (`RESULT_SHOWN_MS`) calls `onDismiss`. It starts anew when the
  text changes and is cleared on unmount.
- One e-ink refresh when the text comes, changes or goes, through the effect `ScreenFrame` has.
- Help and the crash card lie over it.

### 3.3 Who forgets a message

A message is forgotten where it is kept, not hidden on top:

- **Something happened** (`result`, `error`, `notice` from an action): `useManuscriptReview`,
  `useLinkedFiles` and `useOutline` offer `clearStatus()`. × and the timer call the ones the shown
  message was made of; a page turn calls them unless it is an `error`. The same words
  can then come again after the next change, because it is a new message.
- **Something is so** (new files in the folder, `index.txt` changed in Obsidian, files held back,
  blocks under another file's title, the font warning, changed blocks of a file): derived on every
  render, so it can't be cleared. `ManuscriptScreen` keeps a set `told` of texts put away; it
  lives as long as the card. Such a notice is said once per opening. It stays visible where it
  belongs: the Files tab shows all but the font warning permanently.
- A new change clears the linked files' last result (on the `shown` event of `onNoteChange`), so
  an old "Essay.txt updated." is not joined to the next message.

`dismissed` and `shownText` go.

Order when several could show: closing the card, cheat sheet, page jump, then the tab's own, as
today. A `progress` shows in the row at the same time as an `error` or `notice` in the line,
so a refused change is not hidden by the next "Saving…". `ScreenFrame` therefore takes
`progress` and `status` as two props.

### 3.4 Shorter texts

| Today | New |
|---|---|
| Applied 3 changes on 2 pages and removed 4 markers. | 3 changes applied on 2 pages. |
| … 2 pen edits left for later. | … 2 left for later. |
| … Moved 2 paragraphs below down to make room. | … 2 paragraphs moved down. |
| Saving… Manuscript closes by itself when the note is written. | Saving, then closing… (progress) |

Texts that say something was not done, or name a backup, stay as they are: they are the ones
that need the room.

What the buttons no longer say becomes a `notice`: "Essay.txt: 3 changed blocks." with Update file,
"Page 3 has 2 edits waiting: apply or drop them first." with Go to page 3 (the blocker's own
`reason`).

## 4. "Also update" as a setting

- `domain/settingsModel.ts`: new group `linkedFiles: {alsoUpdate: boolean}`, default `true`, read
  with `bool(raw.alsoUpdate, true)`. The version stays 3: an older release ignores the unknown
  key, and a file without it gives the default.
- `useLinkedFiles`: `alsoUpdate` starts from `getSettings()`, and `setAlsoUpdate` also calls
  `updateSettings` (the pattern of `CleanupSection`). The hook reads it with `getSettings()`,
  never `loadSettings()`, so it works at once and doesn't share the cause of #126.
- `files/FilesSection.tsx`: under the file list a `Checkbox` "Update linked files after every
  change", with the hint "For all notes. Off: the button Update file writes them." It shows when
  the note has linked files or a folder.
- What follows a change stays the same: `follow()` writes when it is on, only compares when off.

**Side effect, wanted:** today the tick comes back whenever the card opens. Now "off" stays off,
in every note. Files then fall behind until Update file is tapped, which the Review offers as its
main button whenever no edits wait. The questions before protected blocks leave a file or text
moves to another file are not touched.

## 5. What else changes

- `DEVELOPMENT-POLICY.md` §4 says today that the primary button names the change ("Apply 4
  changes") and that the footer holds the status line. New: the button says the verb, the screen
  above it shows the change, the result says what was done; labels follow the rule of §2 here.
- `domain/markHelp.ts`: Apply, Linked text files. `CleanupSection`: "Apply below does it."
- `README.md`: Apply all, the setting. `CHANGELOG.md`: Changed (row, line, setting), Fixed (button
  out of reach). `design-overview.md`: `ui/`, `domain/footerButtons.ts`, linked files.
- Not in scope: action rows inside panels (`ui/ActionBar.tsx`), the line "Pick a mark" above the
  page, the header.

## 6. Tests

- `__tests__/domain/footerButtons.test.ts`: each case of §2 in its order; every label within the
  rule; the spoken label has the details.
- `__tests__/domain/settingsModel.test.ts`: default on, off is read, garbage gives on, round trip.
- `__tests__/ui/statusLine.test.tsx`: a result goes after 8 s, an error doesn't; a changed text
  starts the time anew; × and the action; nothing left waiting after unmount; the inset.
- `__tests__/ui/linkedFilesFollow.test.tsx`: off is still off after opening the card again.
- `__tests__/note/card.test.tsx`: new labels; the same result twice in a row shows twice; a page
  turn puts a result away and keeps an error; an error stays while "Saving…" runs.
- `__tests__/note/__snapshots__/recordings.test.ts.snap`: only the message lines may change; the diff
  is checked for that.
- Only the device shows: the redraw when the line comes and goes, whether 8 s is long enough, and
  that the row fits. Steps are in #128.

## 7. Steps

1. `footerButtons.ts`, `ScreenFrame` with `secondary`, all labels. This alone brings the button
   back in reach.
2. Kinds, `StatusLine`, `clearStatus`, `told`, the panel's inset.
3. The setting in the Files tab.
4. Shorter texts, help, policy, README, CHANGELOG, design overview.

`npm run check` after each; one device test at the end.

## 8. Quality (`QUALITY-STANDARDS.md` §9)

- **Agreed first.** Proposal and "Also update" as a setting agreed; building waits for Tilman's go.
- **Reuse.** `ScreenFrame`, `PillButton`, `TextLink`, `Checkbox`, `updateSettings`. New: `StatusLine`,
  because no element lies over the body and goes by itself; `footerButtons`, because the labels
  need one place and a test.
- **No dead code.** `accessory`, `dismissed`, `shownText`, `updateLabel` go.
- **State.** Messages: in the hook that made them, until put away. `told`: the open card, keyed
  by text. The setting: `settings.json`.
- **Life cycle.** One timer, cleared on unmount and on a new text.
- **Principles.** The preview before every change stays. No change to what is written to the note;
  no new host calls.
- **E-ink.** No animation; the page is not laid out again; progress doesn't open the line.

## 9. Where it is built

On `release/0.6.0` after `feature/note-model` is merged. That branch rewrote the messages and the
closing of the card (`useSaving.ts`, `useClosing.ts`); building beside it would change the same
lines twice. Fits 0.6.0 as the last step before the release.

## 10. As built

- **Branch.** Tilman chose to build it on `feature/note-model` right away, to test both together.
- **Kinds.** `progress` and `hint` are no kinds of `FrameStatus` but texts of their own
  (`ScreenFrame` props `progress`, `hint`; `useBusyAction` returns `progress`). They stand in another
  place and are never put away. `FrameStatus` is in `ui/frameStatus.ts` with `result`, `notice`, `error`.
- **Choosing the message** is `screens/manuscript/cardStatus.ts` (`joined`, `fileNotices`).
- **Errors** also end when a later change has a result: its text would otherwise stay unseen
  behind the error. While that change is written the error stays.
- **A page that could not be read** is a notice, because the page itself says so too.
- **Results of Import, Export DOCX and Textbox Tools** are notices: they are the last thing the screen has to
  say, so they don't go by themselves.
- **"… is up to date"** on the Files tab is gone: the list there shows each file's state.
- **Go to page n** for a clean up has no notice: the Clean up section says what is in the way.
- **Changing the tab** puts a message away like turning the page.
