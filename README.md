# Manuscript

Manuscript (formerly Textbox Tools) is a Supernote NOTE plugin for working on a typed text by pen:
mark edits by hand, review them, apply them; import text files and export.

It targets the Android-based Supernote plugin runtime only. It does not support iOS.

## Status

Manuscript is in beta. It changes NOTE page elements directly: try it on a copy of a note before
using it on an important notebook. Every change is shown first; Settings → Export → Create a
backup before changes (off by default) also writes a backup of the pages before every change.

New to it? Open Manuscript and tap **?**: **Getting started** explains the buttons and the core
marks and puts a cheat sheet of the marks on a page of your choice.

## First steps

1. Open a note (a copy, to start with) and tap **Manuscript** in the note's toolbar at the top.
   **Files → Import a text file** puts a `.txt` file into the note as textboxes. Or simply type
   into a textbox of your own. For more room between the lines, choose the font Andika in
   **Settings → Layout** first.
2. **Draw a mark onto the textbox**, for example a line through a word.
3. Right after it, **write the new words beside the textbox**, not on it.
4. **Lasso only the new words** - not the textbox, not the mark - and tap **Insertion or
   Replacement** in the lasso toolbar. A moment later the same small number appears at the words
   and at the mark: Manuscript connects them. Keep writing meanwhile.
5. Tap **Manuscript**, check the changes and tap **Apply**.

**Insertion or Replacement is grey, or nothing was tagged?** The lasso holds more than your new
words. Lasso again, without the textbox and without the mark.

Marks that need no new words (delete, close up, swap, …) are just drawn; step 5 applies them.

<img src="docs/user/images/marks/replace.png" alt="Replace: strike the word, write the new word beside the textbox, lasso only the new word" width="600">

### Known limits

- Developed and tested on the Supernote A5 X; the Nomad, Manta and other devices are beta.
- Made for portrait; landscape is untested.
- Fonts that come with the Supernote (for example 851tegakizatsu) can't be read by plugins: marks
  on textboxes in such a font are listed under To decide until you copy the font to
  `MyStyle/Manuscript/fonts` (see Fonts below).
- Handwriting recognition is the Supernote's own; tagged text can need a correction in the review.

## Edit marks at a glance

The same overview as **?** → Marks at a glance in Manuscript. Every mark has a page with a
before/after picture in the help; the pictures are also in [docs/user/images/marks](docs/user/images/marks).

|  | Mark | What it looks like |
|---|---|---|
| <img src="docs/user/images/marks/delete-icon.png" alt="Delete" height="48"> | **Delete** | A line through the words |
| <img src="docs/user/images/marks/replace-icon.png" alt="Replace" height="48"> | **Replace** · + text | Strike, then the new words |
| <img src="docs/user/images/marks/insert-icon.png" alt="Insert" height="48"> | **Insert** · + text | ∧ or V where the words go |
| <img src="docs/user/images/marks/space-icon.png" alt="Add space" height="48"> | **Add space** | ∧ or V with a small cross |
| <img src="docs/user/images/marks/delete-letters-icon.png" alt="Delete exactly" height="48"> | **Delete exactly** | Strike with two short lines |
| <img src="docs/user/images/marks/slash-icon.png" alt="One letter" height="48"> | **One letter** | A slash through it |
| <img src="docs/user/images/marks/punctuation-icon.png" alt="Punctuation" height="48"> | **Punctuation** | ∧ or V with a filled circle |
| <img src="docs/user/images/marks/close-up-icon.png" alt="Close up" height="48"> | **Close up** | An arc under the gap |
| <img src="docs/user/images/marks/close-up-wrap-icon.png" alt="Join" height="48"> | **Join** | Two arcs, end and start |
| <img src="docs/user/images/marks/swap-icon.png" alt="Swap" height="48"> | **Swap** | Over one part, under the next |
| <img src="docs/user/images/marks/paragraph-step-icon.png" alt="Paragraph break at a word" height="48"> | **Paragraph break at a word** | Step mark with a second line |
| <img src="docs/user/images/marks/paragraph-sideways-icon.png" alt="Paragraph break between lines" height="48"> | **Paragraph break between lines** | < or > beside the text |
| <img src="docs/user/images/marks/insert-paragraph-icon.png" alt="New paragraph" height="48"> | **New paragraph** · + text | < or > between paragraphs |
| <img src="docs/user/images/marks/brackets-icon.png" alt="Brackets" height="48"> | **Brackets** · + text | + or ○, then [ text ] - no lasso |

**+ text:** Mark the text, write the new words beside the textbox right after it, lasso only those words and tap Insertion or Replacement.

Grey numbers connect new words to their mark; Manuscript puts them there a moment after you tap. You never write them.

For a quick reference on the page, use **Put cheat sheet on this page** in Getting started:

<img src="docs/user/images/cheatsheet/cheatsheet.png" alt="Manuscript · editing marks" width="600">

## Main Features

### Textbox Tools (lasso panel)

- Split one textbox into sentence-based or paragraph-based textboxes
- Join selected textboxes in reading order
- Clean repeated spaces
- Remove manual line breaks
- See every action's result before applying it; actions that don't fit the selection say why

### Edit Markers

- Recognize handwritten delete markers
- Recognize replace markers as a delete line plus a small loop, with the new text written as the very next thing after the mark, anywhere on the page, and tagged
- Single letters: a strike with two short lines across its ends deletes exactly what is between them; a slash marks one letter, also when drawn slanted
- Close up a space with an arc under the gap; join two lines or two paragraphs with two arcs
- Put in punctuation with a caret and a small circle holding the mark, without tagging
- Support both freehand strokes and Supernote straight-line geometry
- Review all changes before applying them, on the page as it will read after Apply
- Calibrate the text measurement (Manuscript → Settings → Calibration); Write Diagnostic Data (Settings → Diagnostics) saves how the last marks were read, for bug reports

### Replacement and Insertion

- Tag handwritten new text with one lasso button, "Insertion or Replacement", instead of converting it to text first
- The mark drawn just before the text decides: a replace mark makes it a replacement, a caret an insertion; a small number at both shows which belong together
- No mark found? The text keeps a "?". Select mark: draw or lasso the mark and tap the button again; the "?" becomes its number and the text never needs to be written again. Or Insert right here: it becomes a new paragraph where its handwriting starts
- An insertion is written as the very next thing after a caret, anywhere on the page (a V on the line or a ∧ under it): between words, inside a word, or between paragraphs; paragraphs below move down to make room
- Manuscript recognizes the tagged text while you read, shows a picture of the handwriting, and lets you fix the text in place with the Supernote keyboard's handwriting input
- Fine-tune any change by one character (a comma, a space, a letter; a swap's three edges), and drop a change or an unused mark, keeping or erasing your handwriting
- The handwriting and its picture are kept in the plugin folder (`pen-edits/`)

### Comments and Images

- Keep handwriting beside the text as a comment or an image with the lasso button "Comment or Image": a small card asks which; a comment gets a speech bubble with "C", an image a plain double frame (circles stay for the numbers of tagged text)
- Comments and images never change the text: Apply leaves them alone
- Text without a mark ("?") can become a comment or an image, and back: on the tag's cards and under To decide
- Each belongs to the paragraph beside it; in the Review its sign stands beside that paragraph: tap it to read and correct a comment, choose another paragraph, tick it done, or drop it; an image goes before or after its paragraph
- Not exported; images are written to a linked file in a later version

### Manuscript

- The NOTE toolbar button "Manuscript" reads every edit mark on the current page
- The Review is the page as it will read after Apply: new text bold, swapped words italic, handwriting not read yet as "✎ being read"; every change has its sign (the number of its tagged text, or a small picture of its mark) in one column right after the text
- Tap a sign or a line to open its change in a panel over the right side: the handwriting, "Read as" to correct the recognized text in place, Drop…; fine tuning (where it goes, start and end, capitals, punctuation; a swap's edges) behind Adjust…, shown on the page at once
- To decide, listed under the page's text: a mark whose place stayed open, tagged text with a "?" (Pick a mark on this page, Insert right here, Draw a mark in the note), strokes on the text that read as no clear mark; each opens in the same panel
- ‹ 3 / 12 › turns every page, ‹ Edits › goes to the previous or next page with changes or To decide items, reading unread pages on the way; a full page shrinks a little and is otherwise shown in parts; ☰ opens the contents with the pages and edits waiting
- "Apply page" or "Apply all" applies every ready change of the pages read (with backups switched on, one backup of those pages is written first)
- Tap in the left margin beside a paragraph to set its status (open, review, final) or its level, and to edit a heading's text; a new level or text is checked and applied there. Headings of chosen levels get a NOTE title for the table of contents; headings you made with NOTE's own title tool are taken over when a heading change or Clean up changes their page
- Type with a keyboard: from a paragraph's end, under a heading, under a page's last paragraph or on an empty page. Text below moves down only as far as needed, and what no longer fits goes to a new page right after; the other pages stay as they are. It waits while the text there or below it on the page has open edits, or while handwriting is in the way
- A note imported linked to its text file: the file follows every change Manuscript makes (a setting in the Files tab, on by default), and "Update file" writes changes made directly in the textboxes; untouched text is written back exactly, a file changed outside is never overwritten (Save as copy instead)
- Thinking pages, after the end of the text: think something through on a page of its own, with links at its top to the sections it is about. Start one from a comment, a section or a paragraph, or move a comment or paragraph to one that exists (below its text, or on a new page after it if there is handwriting). A small T1 in the Review's left margin marks each linked section, and the Thinking tab lists the pages, open and archived. They are never written to a file or exported, and the links follow when text or pages move
- Text set aside in earlier versions stays on its pages at the end of the note under "Set aside" and is never written to a file or exported; moving text within the note comes back in the page view in a later version
- Clean up layout (Settings → Layout): lay the whole note or one linked file out again with the current margins and sizes; long paragraphs are cut to fit, handwriting stays where it is
- Settings: Layout (per heading level the text size, NOTE title and new page; margins that leave room for handwriting, font, Clean up layout), the export rules, calibration and diagnostics; About shows the version, build and device and What's new in the last versions

### Files: Import and Export

The Manuscript card's Files tab lists the linked files and opens the import and the export; a note
without textboxes opens there.

- Import plain text into NOTE textboxes, from a `.txt` file in any folder (for example `INBOX`), chosen with the Supernote file selector
- Import from URL: download a plain text or Markdown file (for example the session VoiceDraft shares on your phone at `http://<phone>:8787/current.md`), save it as a new `.txt` in INBOX or a folder you choose, then import it like any text file. This is the only time Manuscript uses the network: one request when you tap Download
- One textbox per heading, paragraph or list; headings `#` to `######` recognized, frontmatter left out. Paragraphs end at a blank line, or each line is one ("Each line", for files without blank lines)
- Link the import to its file (on by default): frontmatter, code, tables, callouts and other blocks are kept exactly as they are and shown as framed placeholders, and the file keeps its own style of paragraphs when changes are written back. Without the link they come in as ordinary text
- Every linked file starts on a new page; headings can too (Settings → Layout)
- One font for text, chosen in Settings → Layout: Andika (recommended, installed on request), your own fonts or the system font; space between paragraphs and before headings, and a heading never ends a page on its own
- See the planned pages drawn to scale before importing; the preview updates by itself
- See which textboxes of the page, the note or a page range will be exported, as a list that updates by itself
- Export recognized textbox content into a DOCX file

## Fonts

**Font for text** (Settings → Layout): the import, level changes and Clean up
layout set paragraphs, headings and file titles in one font you choose. The list shows Andika,
your fonts in `MyStyle/fonts`, the system font and the Supernote's own fonts that the plugin knows
of (those with a copy in `MyStyle/Manuscript/fonts`, and those your note uses). A font the plugin
can't read is greyed, with what helps.

**Andika** is recommended: its lines stand further apart than the system font's (about 1.3×), so
there is room for marks between them. It comes with the plugin; **Install** copies it into
`MyStyle/fonts` (nothing is written before you tap it, and an existing file is never replaced)
and chooses it. NOTE's own font picker offers it at once. Andika is © SIL Global, under the SIL
Open Font License 1.1 (`assets/fonts/OFL.txt`, also in the plugin package); it is shipped
unchanged.

Edit markers, Split, Join and Import measure text in the textbox's font, so they know where each
word sits. The system font and fonts you installed yourself (in `MyStyle/fonts`) work as they are.

The fonts that come with the Supernote, such as 851tegakizatsu, sit in a folder plugins can't
read. For those, put a copy of the font file in `MyStyle/Manuscript/fonts`, named exactly like
the font, for example `MyStyle/Manuscript/fonts/851tegakizatsu.ttf`. 851 Tegaki Zatsu is a
free font by 8:51:22 pm (http://pm85122.onamae.jp/); rename the downloaded
`851tegaki_zatsu_normal_0883.ttf`.

Without a readable font, the plugin shows a warning, because word positions and textbox sizes may
be wrong.

## Settings

The plugin remembers the import settings, the page layout, the export pages and rules, the
edit-marker calibration and the heading settings in `settings.json` in its own plugin folder. Tagged replacements and insertions are
kept in `pen-edits/` in the same folder, the paragraphs' statuses in `block-status.json`, and
what a linked import came from (the file's path and its original text) and which files a note is
linked to in `sources/`, together with each linked file's text before the plugin's latest write
to it. Getting started is shown by itself only once (`onboarding` in `settings.json`). What the
plugin reads and writes in detail: [PRIVACY.md](PRIVACY.md).

## Installation

1. Download the latest `manuscript-<version>.snplg` from
   [GitHub Releases](https://github.com/tilmanbergt/manuscript/releases). Betas of the next
   version are there too, marked as pre-releases.
2. Copy the `.snplg` file to the `MyStyle/` folder on your Supernote device.
3. On the device, open Settings → Apps → Plugins.
4. Install it, over the version you have: your notes and settings are kept.
5. Open a NOTE file and use the plugin toolbar buttons.

Developed and tested on the Supernote A5 X; other devices are beta.

## Support

Something wrong? Right after it happens, open Manuscript → Settings → Diagnostics → **Write
Diagnostic Data**. It saves one file to EXPORT with the version, device, settings, how the last
marks were read, the steps of the last tagging actions (kept even when NOTE crashed) and the
errors of this session - your text only if you tick it. Attach it to a bug report.

Settings → About names the version you run, the build and the device.

- Bugs, ideas and questions: [GitHub Issues](https://github.com/tilmanbergt/manuscript/issues)
  (the forms ask for what helps).
- What the plugin reads and writes: [PRIVACY.md](PRIVACY.md). It uses the network only when you
  tap Download in Import from URL.
- Permissions and every file operation, as given to the InkHub review:
  [docs/REVIEW-NOTES.md](docs/REVIEW-NOTES.md).
- Security problems, privately: [SECURITY.md](SECURITY.md).
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).

## Project Structure

A tour of the code, build instructions and the developer documents are in
[docs/dev/README.md](docs/dev/README.md). How the plugin is built:
[docs/dev/design-overview.md](docs/dev/design-overview.md). Rules for every change:
[docs/dev/DEVELOPMENT-POLICY.md](docs/dev/DEVELOPMENT-POLICY.md).

## Development

The project uses npm (`package-lock.json`).

Install dependencies:

```sh
npm ci
```

Check your changes (type check, ESLint with zero warnings, Jest):

```sh
npm run check
```

Build the plugin package on Windows:

```powershell
./buildPlugin.ps1
```

The build writes the `.snplg` file to `build/outputs/`.

## License

MIT, see [LICENSE](LICENSE).
