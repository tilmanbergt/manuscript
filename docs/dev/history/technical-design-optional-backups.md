# Technical design: create a backup before changes, off by default (#101)

Refs #101. A cheaper backup that the plugin can undo from is #102 and not part of this design.

## 0. Requirements (agreed with Tilman)

- Applying changes waits noticeably on "Writing the backup…". The apply flow is stable, so the
  backup is no longer wanted on every change.
- A switch in Settings: **"Create a backup before changes"**, **off by default**.
- Off skips the whole backup step. On writes the backup exactly as today.
- The switch covers **every action that changes a note**: Review apply, Drop with erase
  handwriting, the lasso tools (split, join, clean up, …), Clean up layout and the Outline apply.
- The backup itself is not made cheaper here (#102).

This changes the product principle "Your text is never lost … Before the first change to a page,
the affected text is written to a backup file" (`DEVELOPMENT-POLICY.md` §2). It is a deliberate
exception decided by Tilman; the principle is reworded (§4), the preview before every change stays.

## 1. Today

One function writes every backup: `writeBackupFile(payload)` in `src/storage/backupFile.ts`
(plugin folder found, folder made, JSON written pretty-printed through a temporary file, then
`pruneBackups`). Its callers build the payload first and pass the returned `backupPath` on to the
status line:

| Caller | Payload | Cost before the write |
|---|---|---|
| `actions/markerApply.ts` (Review apply) | textboxes of all pages + pen-edit entries + their strokes | `penEditBackupData` reads every `strokes.json` again |
| `actions/editMarkerDrop.ts` (Drop, erase) | pen-edit entries + strokes | same read (already needed for the entries) |
| `actions/textboxEdits.ts` (lasso tools) | the selected textboxes | none |
| `actions/pageRewrite.ts` (Clean up, Outline apply) | every textbox of the pages + titles taken over | none |

The pen-edit entries from `penEditBackupData` are also used to find the elements to remove
(`penEditElementNums`), so the entries stay needed; only the strokes are for the backup alone.

Nothing reads a backup back. Housekeeping keeps the 3 newest of the last 14 days.

## 2. Design

### 2.1 The setting

`domain/settingsModel.ts`: a new group `backup: {beforeChanges: boolean}`, default `false`,
parsed as `raw.backup.beforeChanges === true` (a missing or broken value means off). Jest:
`__tests__/domain/settingsModel.test.ts` (default off, true read, garbage off, round trip).

### 2.2 One gate for every backup

`storage/backupFile.ts` gets the decision so no caller can forget it:

```ts
/** Writes the backup if Settings asks for one; the payload is built only then. */
export async function backupBeforeChange(
  build: () => BackupPayload | Promise<BackupPayload>,
): Promise<{backupPath: string | null}>;
```

- `await loadSettings()` (the cached promise, so it costs nothing after the start and is never
  read as the default by accident on a fast first tap), then `beforeChanges` decides.
- Off: returns `{backupPath: null}`, builds nothing, writes nothing, prunes nothing.
- On: `writeBackupFile(await build())` as today. A failed backup still stops the action with
  "Nothing was changed".
- `writeBackupFile` stays the only writer and is no longer exported to `actions/`.

The callers pass a builder instead of a payload. In `markerApply.ts` and `editMarkerDrop.ts`
`penEditBackupData` is split: the entries come from the index as now; the strokes are read
inside the builder, so off skips that read. The progress line "Writing the backup…" is shown
only when the switch is on (the gate takes an optional `onWrite` callback for it).

### 2.3 Results and status lines

`backupPath` becomes `string | null` in the four result types. The status lines add
"Backup: <file>" only when there is one (`useReviewWrites.ts`, `useOutline.ts`,
`useTextboxTools.ts` already checks; `editMarkerDrop.ts` already does). No "no backup" note:
off is the normal case.

### 2.4 The switch in Settings

Settings → Diagnostics → section **Storage**, above Clean up now: a switch
**"Create a backup before changes"** with the hint "Saves the original text in the plugin
folder before every change. Off by default; turn it on if you want a copy to recover from by
hand." The existing hint "keeps the 3 newest backups of the last 14 days" stays. Same pattern as
the tag-step switch in the same file (`useState(getSettings()…)` + `updateSettings`).

## 3. Files

| File | Change |
|---|---|
| `src/domain/settingsModel.ts` | `backup.beforeChanges`, default, parse |
| `src/storage/backupFile.ts` | `backupBeforeChange` gate |
| `src/actions/markerApply.ts`, `editMarkerDrop.ts`, `penEditReview.ts` | builder, strokes read only when on |
| `src/actions/textboxEdits.ts`, `pageRewrite.ts`, `outlineApply.ts`, `cleanupApply.ts` | builder, `backupPath: string \| null` |
| `src/screens/manuscript/review/useReviewWrites.ts`, `outline/useOutline.ts`, `tools/useTextboxTools.ts` | status line without a backup |
| `src/screens/manuscript/settings/DiagnosticsSettings.tsx` | the switch |
| `src/domain/helpTexts.ts`, `settings/CleanupSection.tsx` | "with a backup first" only if on |
| `__tests__/domain/settingsModel.test.ts`, `__tests__/actions/pageRewrite.test.ts` | new cases |

## 4. Docs

- `DEVELOPMENT-POLICY.md` §2: "Every action that changes a note shows a preview first and asks
  for confirmation. With Create a backup before changes on (Settings, off by default), the
  affected text is written to a backup file before the first change; if that backup fails,
  nothing is changed." Same wording in `CLAUDE.md`, `AGENTS.md` (P0 rule: flag a backup written
  after the first change or one whose failure doesn't stop the action, *when backups are on*;
  flag any write path that bypasses `backupBeforeChange`), `QUALITY-STANDARDS.md` §7.
- `README.md` (lines on backups), `docs/REVIEW-NOTES.md` (Change and Erase rows),
  `design-overview.md` (step 5 and the principle at the end).
- `CHANGELOG.md` `[Unreleased]`: "Backups before changes are now off by default; turn on
  Settings → Diagnostics → Create a backup before changes to keep them."
- `knowledge/claude/decisions.md`: the decision of 12.12.

## 5. Test plan

- Jest: settings parse (§2.1); `pageRewrite.test.ts` with the switch off writes no backup and
  still changes the pages, on writes it before the first change; a failing backup with the
  switch on still stops the rewrite.
- Device test (goes into #101):
  1. Fresh install or default settings: Settings → Diagnostics → Storage shows "Create a backup
     before changes" off.
  2. Review: apply changes on one page. No "Writing the backup…", the status line names no
     backup, the changes are on the page. Note the time against an earlier build.
  3. Lasso: Split a textbox. Works, no backup named.
  4. Turn the switch on, close and reopen the card: still on.
  5. Apply again and Split again: "Writing the backup…" appears, the status line names the file.
  6. Drop a tagged text with erase handwriting, switch on: backup named; switch off: none.

## 6. Quality (`QUALITY-STANDARDS.md` §9)

- One decision point (`backupBeforeChange`) instead of five checks; callers can't skip it.
- No new file; `backupFile.ts` stays small. Settings follow the existing pattern.
- Risk accepted by Tilman: with the switch off, a wrong change can only be fixed by hand.
  Erased handwriting stays in the pen-edit store for 3 days as today. The preview before every
  change is unchanged.

## 7. Open points

None. Undo from a backup and a cheaper backup are #102.

## As built

- The switch is a checkbox "Create a backup before changes" in its own section **Backups** on
  Settings → Export (`settings/BackupSettings.tsx`): in Diagnostics → Storage (§2.4) it didn't fit
  the page on the device. `writeBackupFile` is private to `storage/backupFile.ts`.
- `penEditReview.ts`: `penEditEntries(ids)` gives the entries; `penEditBackupData(entries)` reads
  the strokes and is called only inside a backup's builder.
- Status lines use `withBackup(message, backupPath)` (`domain/userMessage.ts`). The Drop status
  says "Dropping…" in every case.
- Texts that promised a backup (lasso help, mark help, the paragraph panel, Clean up, the Drop
  hint) now say it only where the switch is named, or not at all.
- Tests: `__tests__/storage/backupFile.test.ts` (off builds and writes nothing, on writes, a
  failed write throws), `pageRewrite.test.ts` (same changes without a backup), settings parsing.
