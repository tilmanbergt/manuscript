# Technical design: thinking pages

Status: built on `release/0.6.0`, waiting for its device test (§15: where the build differs). Issue: #118. Screen designs:
https://claude.ai/artifact/WHnq9Kbyc1zWQe1AGSK4NN, boards 1 to 8 (the last board, putting text into the essay, is
not part of this design, §9).

Priority of this design (Tilman): reuse existing code and simplify it where possible, reuse the UX
patterns, name what is too complicated and leave it out at first.

**In short.** A thinking page is a Set aside divider with its own title. The aside area already
keeps everything after its divider out of the export, the linked files and Clean up, gives it a
title in NOTE's table of contents and an entry in the contents ☰. What is new: several such
dividers with their own names, links on them, a list of them, a sign in the margin. Nothing new is
stored in the plugin: the note itself holds the pages and their links.

## 1. Requirements as decided (Tilman, 2026-12-25)

- R1 A thinking page belongs to one note, links to any number of sections or paragraphs at its top,
  and is otherwise free for the pen. It is not part of the text. It may later run over several pages.
- R2 It starts from a section or, mostly, from a comment. The comment is recognized, becomes a textbox
  on the thinking page and goes from its page.
- R3 The Review shows a small sign in the margin beside paragraphs with a thinking page. An own area
  in the plugin ("Thinking") lists them. From there one gets to the page in the note.
- R4 It ends archived, or in the text: by default all its textboxes go in, single ones can be left
  out, and the comment it started from is left out unless chosen.
- R5 Simple first: R4's "in the text" may be the user's own copy and paste at first.
- R6 A paragraph can be moved from the text to a thinking page, a new one or one that exists. This is
  Set aside again, as the same concept (Tilman, 2026-12-26).
- R7 A comment can be moved to an existing thinking page too, as a paragraph there. For comments and
  paragraphs: a page with only textboxes takes the text below them, a page with handwriting gets a new page
  after it (Tilman, 2026-12-26).

## 2. Current state (`main`, 0.5.0)

- **Aside area** (`domain/noteRegions.ts`): from the first textbox tagged `k: 'a'` to the note's end.
  `fileSegments`, `exportClassification.textPartOf`, `cleanupLayout.blocksInScope`,
  `outlineLayout.layoutNote`, `noteTitlesPlan`, `paragraphOf` and `outlineContents` honour it by
  position. More than one divider already works (tried with the current code): `buildOutline` makes each one a block of kind
  `aside` with rank 0, `buildContents` a top entry of its own, `planTitles` gives each its title.
  No screen creates a divider since the Outline tab went (#86).
- **Pages** are added and written by `actions/pageRewrite.ts` (`rewritePages`: save, read again,
  backup, add pages, change, insert, titles). Text added to the essay goes in before the aside
  area (`insertAt`), which moves the page numbers after it.
- **Comments** (`NoteSide.tsx`): recognized with Read, corrected with Correct, paragraph known
  (`paragraphOf`). Dropping with "erase the handwriting" exists for other tagged text
  (`actions/editMarkerDrop.ts`): backup with the strokes, elements deleted, entry marked dropped,
  stored handwriting kept 30 days.
- **Block ids**: `ensureBlockId` gives a textbox an id that survives moves and Clean up. Lasso
  Join and Split lose it (#113).
- **Links**: Manuscript writes none. Kept GTD does, on the device in daily use: an element of type
  600 from `createElement`, `element.link` with category 0 (text), style 0 (underline), rect,
  `destPath`, `destPage`, `showText`, inserted with `PluginFileAPI.insertElements`, found again by
  its `userData`, replaced by delete and insert. This is the same way `supernote/noteTitles.ts`
  writes titles. `PluginNoteAPI.insertTextLink` can't carry `userData` and needs the page open, so
  neither plugin uses it. Kept GTD links to other files' first page (`destPage` 0); a link to a
  page of the same note works the same (Tilman); checked with the first build (§8).

## 3. How it works for the user (first version)

1. **From a comment.** The comment panel gets "Move to a thinking page ›" beside "Use as text ›". It
   waits until the comment is read. A tap shows, in place of the buttons, the choice of "New page: T1 · The
   first steps" and the note's open thinking pages, and what will happen, as Drop does:
   - new: *"New page at the end of the note. This text becomes a textbox there; the handwriting and its
     sign go from page 4."*
   - existing: *"This text becomes a textbox on T1 · The first steps, below the text there. …"*, or
     *"…, on a new page after page 24, because that page has handwriting. …"*, or *"because that page is full"*.

   **Move** · Cancel. The text shown is the one of "Read as", so checking and correcting it is the step
   that exists already (boards 1, 2 and 2b).
2. **From a section.** A tap in the left margin opens the paragraph panel as today. Below Status and
   Level it lists "Thinking pages": each open one with "Go to the page ›", then "New thinking page"
   and "Link to a thinking page…" (a list of the note's open ones; a tap writes the link). A paragraph
   links itself, a heading its section.
   **Move a paragraph out of the text.** For a paragraph the panel also has "Move to a thinking page ›":
   the same choice and question: *"This paragraph goes from page 4 to T2 · Scraps, below the text there. The
   gap stays until Clean up layout."* **Move** · Cancel. The page links back to the section the paragraph
   came from. Who wants a place for scraps names a thinking page "Set aside"; there
   is no second button for it. The way back is NOTE's lasso, cut and paste.
3. **On the page.** Title on top ("T1 · The first steps", the section's title, changed in the
   Review like any heading, #119: under its NOTE title it can't be edited on the page), under it the links, then the comment's text, then free space. A link is removed by
   erasing it, a thinking page by deleting its page: both in NOTE, no buttons in the plugin.
4. **In the Review.** T1 stands in the left margin beside the linked heading or paragraph. The margin
   is one tap area already, so the sign needs no touch handling of its own.
5. **Thinking tab**, between Review and Files: one column, a row per thinking page: title, page, its
   linked sections (a tap shows that page in the Review), "Go to the page ›", and Open/Archived as
   the status choice. Archived ones are listed last, in grey.
6. **Toolbar on a thinking page**: Manuscript opens on the Review of that page as on every page, so
   marks can be applied there too; the Thinking tab has its row framed (board 8).
7. **Into the essay**: the user copies textboxes with NOTE's lasso, pastes them where they belong, and
   archives the page. Pasted text belongs to the file of the section it lands in, as all text does.

## 4. Data: everything in the note

| What | Where | Form |
|---|---|---|
| Thinking page | its title textbox | block tag `{v:1, id, k:'a', t:n}`: the aside divider's kind plus `t`, the number in "T1" |
| Which pages and text belong to it | position | everything after the title up to the next divider; more pages need nothing |
| Link | the link element | block tag `{v:1, id, k:'l', to:<block id>}` (new kind `l`) |
| Open or archived | `block-status.json` | the existing status of the title's block: `final` is shown as "Archived" |
| The comment it started from | its textbox | `c: 1` in the block tag, so a later "put into the essay" leaves it out |

- Owner is the note: links and pages move, copy, sync and disappear with it. No new file, no index,
  nothing to clean up.
- `k:'a'` instead of a new kind: an older Manuscript reads such a page as set aside and keeps it out of
  the text.
- The number is the highest `t` in the note plus one; it stays when others go.
- **Pasted titles.** NOTE's copies keep `userData`. A title pasted into the essay would put all text
  after it outside the essay. Rule in `asideStart`: a title with another one of the same id later in
  the note, and with a textbox above it on its page, is a pasted copy and counts as plain text. This
  needs page and order of the items, so `asideStart` takes the items instead of their tags only.
  Its result stays visible: the export says how many textboxes it leaves out, as today.

## 5. Building blocks

### 5.1 Making a page and moving text there: `actions/thinkingPages.ts` (new)

Three actions: `makeThinkingPage(notePath, target)` for an empty page from a section,
`moveToThinkingPage(notePath, source, target)` and `linkToThinkingPage(notePath, pageBlock, target)`.

**Move**: the source is a comment or a paragraph, one at a time; the target a new page or an open
thinking page. One path for all four cases, and an empty page is its first two steps without a text:

1. `ensureBlockId` on the section the page links back to: the heading of the comment's paragraph or of the
   moved paragraph, else the paragraph above it; neither: no link.
2. The text is written first (`rewritePages`, no blocks to change; `fitText`, paragraph style). Backup,
   progress, titles and the Review's knowledge of new pages come with it.
   - **New thinking page**: `append: 1`, with the title (the divider's style from `asideArea.ts`) and the text.
   - **Existing one**: `placeOnPage` (`domain/thinkingLinks.ts`, pure) looks at its last page. Only textboxes,
     our links and NOTE titles there, and room for the text: below the lowest of them, with the usual gap.
     Anything else on it (handwriting, picture, shape, something of another plugin) or no room: a page is
     inserted after it (`insert`) and the text starts at the top margin. No search for gaps between
     handwriting. The next text finds a page with only textboxes and goes below this one.
3. `insertLinks` for the section, on the page with the title. A link that exists already isn't written
   twice. No free slot (§5.2): the text is moved all the same, and the message says the link is missing.
4. Only now the source goes: a comment's handwriting and sign (§5.4), or the paragraph, with a second
   `rewritePages` that only removes, as it removes before it inserts. If a step before fails, the source is
   untouched. If this one fails, the text exists twice and the message says so; nothing is lost.

Tags: a paragraph keeps its block tag (id and status stay). A comment that starts a page gets `c: 1`; one
added to an existing page is an ordinary paragraph there.

A paragraph waits while it has edits, as a level change does; a comment waits until it is read. A moved
paragraph's own comments and images stay where they are, and the question says so. A linked file loses the
paragraph with its next update, as with any text removed from the note.

**Link**: `ensureBlockId`, then `insertLinks` into the first free slot (§5.2).

All three run through the Review's `writeNote`, as the comment actions do, and end like a
Clean up (`recheck`, outline read again, page count refreshed).

### 5.2 Where links stand: `domain/thinkingLinks.ts` (new, pure)

- Eight slots under the title: two columns of four, one line each, "The first steps · p. 4" cut at a
  word. A slot is free when no element's rect touches it, handwriting included. None free: the panel
  says "No room for another link on this page: move a link or make space under the title."
- A link the user moved stays where it is; only its text and target are kept right.
- `planLinks(links, blocks)`: which links have another page or title than their block now. A block no
  longer found: the link stays as it is and the Thinking tab says "Section not found".

### 5.3 Keeping links right

`syncLinks(notePath)` in `actions/titleSync.ts`, beside `syncTitles` and built like it: read, plan,
delete what is wrong, insert it anew on the same rect. It runs

- after every `rewritePages` and import, right after the titles, only if the note has links;
- on "Go to the page ›".

It changes only the plugin's own links, so it asks for nothing, as with titles. Not covered: pages the
user inserts or moves in NOTE itself until one of these runs (§8: NOTE may follow them by itself).

The scan (`actions/textboxScan.ts`) reads all elements of every page already. It returns the links it
passes (`ScanSummary.links`), and the outline cache keeps them with the textboxes: no extra host call.

### 5.4 Comment off the page

`editMarkerDrop.ts` has the whole sequence for "drop and erase the handwriting" inside one function.
Its core (find the elements, backup with strokes, save, delete, mark dropped) becomes
`erasePenEdits(notePath, page, ids)`, used by Drop and by thinking pages. The handwriting stays stored
for 30 days as after any such Drop.

### 5.5 Screens

- `MoveToThinkingPage.tsx` (new, in `review/panel/`): the choice and its question, one component for the
  comment panel and the paragraph panel.
- `NoteSide.tsx`: one button; the question uses the layout of `NoteDropConfirm`, made a small shared
  `AskInPlace` in `ui/`, since it is the second use.
- `ParagraphPanel.tsx`: the list and the move, with `TextLink`s and `partStyles`. Kind label "Thinking page".
- `PageBody.tsx`: signs with the existing `MarkSign` (`{type: 'number', label: 'T1'}`) at the
  paragraph's first line, left of the paragraph bar; two or more as "T1" and "+n" (`lineSigns`).
  The file has 648 lines and gets one small component, `review/ThinkingSigns.tsx`.
- `screens/manuscript/thinking/ThinkingTab.tsx` (new): `PagedSection`, `TextChoices`, `TextLink`.
- The outline is read in the background once the Review's own page checks are done, so the signs come
  without a tap. From the cache they show at once.

### 5.6 Lasso Join and Split keep the block id (#113)

Part of this feature (Tilman), as links would lose their section otherwise. `textboxEdits.ts` writes
the new textboxes with `insertText`, which carries no `userData`. It uses the shared insert (S1)
instead, into the open note (`insertPageElements`, as the numbers of tagged text), since the lasso's textboxes
are deleted there too: Join keeps the tag of its first textbox, Split gives it to the first part. If NOTE
refuses, the text goes in with `insertText` and the message says that the tag is lost. A link to a later textbox of a Join finds no section any more, and the tab says so.

### 5.7 Text and edits on thinking pages

They work as on every page: tagging, Insertion or Replacement, "Insert right here", brackets, marks and
Apply go by page and never ask whether it is in the aside area. Nothing to build. New textboxes there
belong to the thinking page by position. As on every page, Apply moves textboxes that are in the way
of longer text, but not free handwriting, nor the links. Only a title that grows to a second line can
run into the links.

## 6. Simplifications of existing code

Each is a commit of its own before the feature, without a change for the user.

| # | Today | After |
|---|---|---|
| S1 | "create element, fill it, insert, check, give back" is written three times: `insertTitles`, `insertTextboxesIntoFile`, `insertTextboxPages` (which also builds the textbox a second time) | one `insertBuiltElements(notePath, page, builders)` and one textbox builder in `supernote/`; links are a fourth small builder, not a fourth copy |
| S2 | erasing tagged handwriting is part of Drop's function | `erasePenEdits`, shared (§5.4) |
| S3 | `pageRewrite`, import and Restore titles each call `syncTitles` | they call one `syncOwnElements(notePath, pages)`: titles, then links. Restore titles puts links right too |
| S4 | unused move, set aside and delete code (#86) and the layout for notes set aside before the divider existed | not needed here. Suggestion: decide #86 now that the aside area has a new use: keep the area, remove the unused plans until #77 is designed |

"Set aside" and "thinking page" then are one thing in the code: a named part after the text. "Move to a
thinking page" brings Set aside back for paragraphs; #77 keeps moving text within the essay and moving
whole sections.

## 7. UX patterns reused

| Pattern | From |
|---|---|
| Question in place of the buttons before something goes | Drop of a comment |
| Correcting the text before it is used | "Read as" · Correct |
| Left margin tap opens the paragraph's panel | paragraph panel |
| Sign beside a line, "+n" for more | margin signs of changes |
| "Go to the page ›" closes the card and shows the page | "Note ›" in the Review |
| Status choice for open and archived | paragraph status |
| Entry in ☰ and in NOTE's table of contents | aside divider and its title |

## 8. Links: checked with the first build

A link to a page of the same note works like one to another file (Tilman, 2026-12-25), so there is no
probe beforehand. The first device test looks at: the link opens the right page (`destPage` counted
from 0 or 1), its `userData` survives save and reopen, and whether NOTE corrects a link by itself when
a page is inserted before its target.

## 9. Too complicated for the first version

| Left out | Why | Instead | Later |
|---|---|---|---|
| Put its text into the essay by the plugin | inserts across pages, lays them out again, meets handwriting in the way; it is the engine of #77 with a new screen | lasso copy and paste, then Archived | with #77; the tags (`c: 1`) are there already |
| T1 as a sign and link on the essay page itself | it would have to move with its paragraph at every apply and Clean up, counts as handwriting in the way, and the margin is narrow | T1 in the Review's margin; ☰ | after #109, which moves things with their paragraph |
| Move a whole section to a thinking page | many textboxes over several pages, with subheadings | paragraph by paragraph | with #77 |
| Move a paragraph back by the plugin | same engine as putting text into the essay | lasso cut and paste | with #77 |
| Find a free place among handwriting | gaps between strokes are hard to judge | a new page after the last one (R7) | if missed |
| Rename, remove link, add a page, delete in the Thinking tab | NOTE does all of it on the page itself | the title: Edit in the Review (#119); the rest: erase, insert or delete a page in NOTE | not planned |
| Opening the Thinking tab from the toolbar | second rule for where Manuscript opens | row framed in the tab | if missed |

## 10. Files

| File | Change |
|---|---|
| `domain/blockTag.ts` | kind `l`, fields `t`, `to`, `c` |
| `domain/noteRegions.ts` | pasted titles (§4); callers pass items |
| `domain/thinkingLinks.ts` (new) | slots, `placeOnPage`, `planLinks`, pages with their links from the scan, next number |
| `domain/outlineModel.ts` | `thinking: number \| null` on a block |
| `domain/exportClassification.ts`, `actions/textboxScan.ts`, `actions/manuscriptCache.ts` | links in the scan and the cache |
| `supernote/pageElementInsert.ts` (new), `noteTitles.ts`, `noteTextInsertion.ts` | S1 |
| `supernote/noteLinkElements.ts` (new) | the link builder |
| `actions/titleSync.ts`, `pageRewrite.ts`, `importLinking.ts` | S3, `syncLinks` |
| `actions/editMarkerDrop.ts` | S2 |
| `actions/textboxEdits.ts` | §5.6 |
| `actions/thinkingPages.ts` (new) | §5.1 |
| `actions/rewriteCheck.ts` | our links are not handwriting in the way |
| `screens/manuscript/*` | §5.5; `ManuscriptScreen` one more tab |
| help, `README.md`, `CHANGELOG.md`, `design-overview.md` | with the build |

## 11. Steps

1. S1, S2, S3.
2. Lasso Join and Split keep the block id (§5.6, #113).
3. Pages, links and their sync; a comment or a section to a new page. Usable from here on: ☰ lists the
   pages.
4. Margin signs and Thinking tab.
5. Move to an existing thinking page, and paragraphs.
6. Help. Then use it for a while before deciding on §9.

## 12. Test plan

Jest:
- `textboxEdits`: Join and Split keep the block id (#113).
- Review and Apply on a thinking page: an insertion as a new textbox, an edit of a textbox.
- `blockTag`: new fields read and written; a tag without them unchanged.
- `noteRegions`: thinking title starts the area; pasted title in the text doesn't; a copied thinking page
  stays outside the text; the last title moved up on purpose does start it.
- `fileSegments`, `exportClassification`, `cleanupLayout`: text on thinking pages in no file, no export,
  not laid out, with one and with two dividers.
- `outlineContents`: one top entry per thinking page.
- `thinkingLinks`: slots (free, handwriting in one, all full), page or title changed, block gone, link
  moved by the user.
- `thinkingPages` flow with the SDK mocks: page first, then the comment; a failed insert leaves the
  comment; a failed erase reports it.
- `placeOnPage`: only textboxes, links and titles: below the lowest; one stroke, a picture or a shape: new page;
  full: new page; the text after that goes on the new page.
- Moving a comment to an existing page: an ordinary paragraph, link not twice, all slots taken: text moved and
  the missing link reported.
- Moving a paragraph: written before removed; new page and existing one; id and status
  kept; link to its heading, to the paragraph above, none, not twice; refused with edits waiting; a
  failed removal reports it; the next file update leaves the paragraph out.
- `titleSync`: links only touched when wrong; other plugins' links never.
- Existing tests of titles, import, Drop stay green through S1 to S3.
- Screens: the comment's question, the panel's list, the tab, the signs with one and three pages.

Device (in the issue with the build): make a page from a comment and from a section; follow the
links; Clean up and add a page before, follow again; copy a textbox into the essay and export; move
a paragraph and a comment to a new thinking page, to one with only textboxes and to one with handwriting; insert
handwriting as a textbox on the thinking page and edit it with marks; archive and open again; delete the page in NOTE.

## 13. Quality (`QUALITY-STANDARDS.md` §9)

- Agreed: R1 to R5 with Tilman on 2026-12-25, R6 and R7 on 2026-12-26; building waits for his go on this design.
- Reuse: §5 to §7. New modules: links (nothing writes links today), the actions of thinking pages, the tab.
- UI: `src/ui/` and `theme.ts`; one new shared element, `AskInPlace`, taken from existing code.
- State: in the note (§4); status in the existing file by block id. Lost with a reinstall: only
  "Archived", as all statuses.
- Side effects: page numbers after the text change as today; titles in NOTE's table of contents; the
  aside rule for pasted titles touches export and linked files, so it is tested there.
- Principles: question before a comment or paragraph goes, page written before anything is erased, backup when
  switched on, handwriting stored 30 days.
- Host calls: none more on opening except the background scan; links are written only when wrong.

## 14. Decisions

Tilman, 2026-12-25: a new page's title is "T1 · " and the title of its section; the feature goes into
0.6.0; start without T1 on the essay page itself; #113 is part of this; no link probe beforehand.
2026-12-26: "Move to a thinking page" is part of it, for paragraphs and comments, to new and existing pages
(R7). Order within 0.6.0: `technical-design-0.6.0-together.md`.

## 15. Where the build differs

- `syncLinks` and `syncOwnElements` are in `actions/ownElements.ts`, not in `titleSync.ts`: links need the
  scan of the whole note, titles don't. Restore titles moved there too.
- A link's title is cut at a fixed 24 letters instead of by the link's width, so a link NOTE draws narrower isn't
  written anew each time.
- No `fitText`: a text that doesn't fit under the links of a new page starts that page's second one. A
  paragraph keeps its own size, style and width.
- `domain/thinkingPages.ts` holds the list, signs and questions, `domain/thinkingLinks.ts` only places on the page.
- Writes run through a new `changeNote` of the Review instead of `writeNote`: pages come and go, so the note
  is read again as after an apply.
- The margin shows "T1" and "+1" side by side, not one below the other, so a one-line paragraph has room.
- The way out of a thinking page for a paragraph is NOTE's lasso; Move is offered for paragraphs of the text only.
- Text on thinking pages is never laid out again when a heading there grows.
