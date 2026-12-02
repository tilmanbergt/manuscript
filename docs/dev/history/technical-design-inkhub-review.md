# Technical design: InkHub review readiness

Make Manuscript pass Ratta's InkHub plugin review: permissions match the functions, nothing is
deleted, overwritten or sent without the user's action, no permission is bypassed, nothing
disturbs normal use of the device. Branch `feature/inkhub-review`. No screen design: removals and
texts only.

## 0. Decisions

| # | Decision |
|---|---|
| D1 | **Check write access** goes. It was a probe (write, read back, delete a file next to a linked file) to learn whether plugins may write there; write-back answers that by itself. It was the only delete in a user folder, without FILE:DELETE. |
| D2 | **No clipboard.** The backup summary on the clipboard overwrote what the user had copied, on every Apply. |
| D3 | **Log All Textboxes** goes with its Details screen; the diagnostic data carry the page's textboxes instead. |
| D4 | Permissions stay FILE:READ, FILE:WRITE, INTERNET. No FILE:DELETE. |
| D5 | Writing a text file uses one method, the one that works on the device; no fallback chain. |
| D6 | Users reach only the six shared folders the Supernote grants plugins; Manuscript adds no path check of its own. |
| D7 | "Report a problem" is called **Write Diagnostic Data**; its file `manuscript-diagnostics-<time>.json`. |

## 1. Steps

| Step | Content |
|---|---|
| C1 | `writeTextFile` warns (folder only) before falling back to the direct write; the warning lands in the session's errors and so in the diagnostic data. Device test D1 reads which method the device uses. |
| C2 | `backupFile.ts` without `Clipboard`; `buildClipboardSummary`, `CLIPBOARD_PREVIEW_LIMIT`, `clipboardSummary` fields gone. ESLint `no-restricted-syntax` refuses `Clipboard` from `react-native` and `@react-native-clipboard/clipboard` (a syntax rule, because the layer overrides replace `no-restricted-imports`). |
| C3 | `ToolsDetailsScreen.tsx`, the `'log'` action kind, `logAllCurrentPageTextboxes`, `buildTextboxLogItems`, `formatTextboxLog*` gone. `reportTextboxes` (`domain/reportSections.ts`): every element with a textbox, page order, rectangle, font size, font file name, alignment, frame settings, text length and lines, never words. |
| C4 | Check write access gone: button, `checkAccess`, `checkSourceWriteAccess`, `writeAccessText`, `checkWriteAccess`, `deleteFile`. |
| C5 | Rename to Write Diagnostic Data in the UI, help, docs and the bug-report form; code names (`problemReport`, `REPORT_KIND`) stay. |
| C6 | `docs/REVIEW-NOTES.md`; PRIVACY.md (clipboard, folders, clean-up only in the own folder); `PluginConfig.json` description names the download; DEVELOPMENT-POLICY §2 "No side effects outside the task". |
| C7 | After D1: `writeTextFile(path, text): Promise<void>` with the one method and its read-back check; `WriteMethod` and the C1 warning go. |

Release (R8): the InkHub build comes from the release script, which sets the version in
`package.json`, `PluginConfig.json` and the CHANGELOG together.

## 2. Device test

1. Lasso screen: no Details; split/join/clean work, backup written.
2. Copy a word, Apply marks, paste: the copied word comes.
3. Files: no Check write access; write-back, Save as copy, Save to EXPORT work.
4. Write Diagnostic Data: `manuscript-diagnostics-….json` in EXPORT with `textboxes`, no words
   without the tick; with or without the C1 warning (D1).

## As built

- Built on `feature/review-speed-copies`, which already removed the temporary Layer experiments
  (a test tool that wrote layers and a scratch page into the open note).
- `reportTextboxes` lists every element that carries a textbox, not only normal main-layer ones,
  in page order; the ticked page text lists the same elements in the same order (empty text
  included), so entry i of both is the same textbox.
- D1 on the device (write-back into INBOX): the host's `FileUtils.copyFile` wrote the file. C7
  keeps that method; the direct write and the C1 warning are gone.
