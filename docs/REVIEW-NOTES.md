# Manuscript - notes for the plugin review

Manuscript is a plugin for the Supernote NOTE app. You work on a typed text (textboxes in a
note, often imported from a `.txt` or Markdown file) with the pen: you mark edits by hand, review
them in the plugin, and apply them to the textboxes. A linked text file can be written back.
Source code: https://github.com/tilmanbergt/manuscript (MIT). `npm run check` runs the type
check, ESLint and about 950 tests.

## Permissions

| Permission | Used for | Asked |
|---|---|---|
| `FILE:READ` | the open note; text files you choose to import or link; fonts in `MyStyle` (to measure text) | at start |
| `FILE:WRITE` | the open note (only on Apply, after a preview); writing back a linked text file; Save as copy; files in EXPORT (DOCX, diagnostic data, cheat sheet); downloads of Import from URL | at start |
| `INTERNET` | only **Import from URL**: one HTTP(S) GET of the address you typed, when you tap Download | right before the first download of a session, never at start |

No `FILE:DELETE`: Manuscript deletes nothing in the shared folders.

## Files

| What | Where | When |
|---|---|---|
| Read | the open note; `.txt` files and folders you choose with the Supernote file selector; `MyStyle/Manuscript/fonts`, `MyStyle/fonts`, `/system/fonts` | when you open Manuscript, import or link |
| Change | textboxes, pages and titles of the open note | only when you tap Apply (or Clean up) on a screen that showed the change first; with Create a backup before changes on (Settings, off by default), a backup of the affected text is written to the plugin's folder before |
| Erase | your handwriting of a tagged text | only when you drop it and choose to erase it; with backups on, a backup is written first |
| Overwrite | a linked text file | only after Apply or Update, and only when the file wasn't changed outside since the plugin last wrote it; a copy of the earlier text stays in the plugin's folder |
| Create | a copy next to a linked file (Save as copy); `index.txt` in a folder you bound to a note; a downloaded `.txt` (never overwrites, a new name instead); DOCX, diagnostic data and cheat sheet in EXPORT | on your action |
| Delete | only in the plugin's own private folder: done pen edits after 3 days, old backups, temporary files, copies of an unlinked file | a few seconds after Manuscript opens, or Clean up now |

## Network

The only network code is `src/supernote/httpFetch.ts`; ESLint refuses `fetch`, `XMLHttpRequest`,
`WebSocket` and `EventSource` in every other file. A download sends the address and an `Accept`
header, nothing from the device. No connection stays open, nothing is polled, no telemetry.

## What it never does

- No clipboard (an ESLint rule refuses it).
- No upload. **Write Diagnostic Data** saves one local JSON file to EXPORT; the user decides
  whether to attach it to a bug report. The page's text is in it only when ticked.
- Nothing runs while Manuscript is closed, except the lasso buttons' own work and, only when the
  user switches on Settings → Ink test → "Record pen timeline", a pen-up listener that records
  times and stroke positions in memory (no text, no file). While it is open, it checks the note's
  pages in the background (reading only) and cleans its own folder.
- No folder outside the ones the Supernote grants plugins and the plugin's own folder.

Details for users: [PRIVACY.md](../PRIVACY.md).
