/**
 * The words of the edit-marker help (technical-design-mark-help.md §4): one entry per mark, in
 * the order of the overview, and the blocks about the review that follow the marks. The pictures
 * with the same ids are drawn from docs/user/marks/marks.mjs (`npm run marks`); a test checks
 * that every entry has its picture and icon.
 */

export type MarkHelpEntry = {
  /** The picture's id in docs/user/marks/marks.mjs. */
  id: string;
  name: string;
  /** One line on the overview: what the mark looks like. */
  glance: string;
  /** Whether the mark takes tagged handwriting, written as the very next thing after it. */
  needsText: boolean;
  /** How to draw it: one or two sentences. */
  draw: string;
  /** The limits that matter, short; not every rule. */
  keep: string[];
};

export type HelpBlock = {title: string; text: string};

/**
 * A block of Getting started (technical-design-release-readiness.md §5.1): text, optionally the
 * overview rows of some marks below it, and the cheat sheet button.
 */
export type StartBlock = HelpBlock & {marks?: string[]; cheatSheet?: boolean};

export const MARK_HELP: MarkHelpEntry[] = [
  {
    id: 'delete',
    name: 'Delete',
    glance: 'A line through the words',
    needsText: false,
    draw: 'A horizontal line through the words, with the pen or the straight-line tool.',
    keep: [
      'One line of text per stroke: draw another for the next line.',
      'A comma right after a struck word stays unless your line reaches it.',
      'Tag new words written right after the strike, and it becomes a replacement.',
    ],
  },
  {
    id: 'replace',
    name: 'Replace',
    glance: 'Strike, then the new words',
    needsText: true,
    draw: 'Strike the words. Then, as the very next thing, write the new words beside the textbox and tag them. Manuscript draws a small ring with the number by the strike.',
    keep: [
      'Lasso only the new words: not the textbox, not the strike.',
      'A loop or small circle of your own after the strike works too; the number goes into it.',
      'No mark found? The card offers Select mark or Insert right here.',
    ],
  },
  {
    id: 'insert',
    name: 'Insert',
    glance: '∧ or V where the words go',
    needsText: true,
    draw: 'A ∧ or V on the line, its tip between two words or inside a word. Then, as the very next thing, write the new text beside the textbox and tag it. Manuscript puts the number in a ring between the legs.',
    keep: [
      'In a gap it adds words, with spaces; between letters it adds letters, without.',
      'A tip between two lines goes to the nearer one; the panel says so until you tap "Looks right".',
    ],
  },
  {
    id: 'space',
    name: 'Add space',
    glance: '∧ or V with a small cross',
    needsText: false,
    draw: 'A ∧ under the gap (or a V over it) with a small cross (+, × or #) at its tip. Nothing to write.',
    keep: [
      'Works inside a word: "thisword" becomes "this word".',
      'A caret with no cross and no tagged text is ignored, never guessed.',
    ],
  },
  {
    id: 'delete-letters',
    name: 'Delete exactly',
    glance: 'Strike with two short lines',
    needsText: false,
    draw: 'Strike the letters and draw a short line across each end of the strike, exactly where the deletion starts and ends. Nothing to write: exactly what is between the lines goes.',
    keep: [
      'The short lines mark exact places, from one letter to several words, even inside a word; a strike alone takes whole words.',
      'To replace exactly that part, tag new words written right after the short lines; Manuscript draws the ring with the number.',
    ],
  },
  {
    id: 'slash',
    name: 'One letter',
    glance: 'A slash through it',
    needsText: false,
    draw: 'A short slash through the letter: on its own it deletes the letter; with tagged text written as the very next thing after it, the text replaces it.',
    keep: [
      'One letter (or punctuation mark) per slash; a slash through a space is ignored.',
      'Want the number somewhere else? Draw a small circle near it right after the slash; the number goes into it.',
    ],
  },
  {
    id: 'punctuation',
    name: 'Punctuation',
    glance: '∧ or V with a filled circle',
    needsText: false,
    draw: 'A ∧ or V with its tip where the mark goes, and a small circle between or below its legs with the mark written inside: , ; . : \' or -. Nothing to tag.',
    keep: [
      'Commas and full stops attach to the word before; a hyphen in a gap joins the two words.',
      'If it isn\'t read clearly, the review asks you to tap the right mark - it never puts in a letter.',
    ],
  },
  {
    id: 'close-up',
    name: 'Close up',
    glance: 'An arc under the gap',
    needsText: false,
    draw: 'A flat arc under the gap between two words (or over it), from the last letters of one word to the first of the next.',
    keep: [
      'One gap per arc; the arc opens toward its line.',
      'A dash or comma at the gap stays unless you tick "Also remove" in the review.',
    ],
  },
  {
    id: 'close-up-wrap',
    name: 'Join',
    glance: 'Two arcs, end and start',
    needsText: false,
    draw: 'The same arc twice, as if the words were on one line: one after the last word of the line, one before the first word of the next.',
    keep: ['After a paragraph and before the one right below it, the arcs join the two.'],
  },
  {
    id: 'swap',
    name: 'Swap',
    glance: 'Over one part, under the next',
    needsText: false,
    draw: 'Up at the start, over the first part, down between the parts, under the second part, up at the end (|‾‾|__|), or under first and over second.',
    keep: [
      'Over several lines, a start corner, the middle piece and an end corner are enough.',
      'Punctuation stays where it was; a delete or replacement inside a part is made first.',
    ],
  },
  {
    id: 'paragraph-step',
    name: 'Paragraph break at a word',
    glance: 'Step mark with a second line',
    needsText: false,
    draw: 'Under the line, straight up at the gap, on above the next word (or falling), plus a second short line next to the upright (_||‾).',
    keep: [
      'Without the second line a step is the middle of a swap, or listed under To decide.',
      'The rest becomes a textbox of its own; paragraphs below move down.',
    ],
  },
  {
    id: 'paragraph-sideways',
    name: 'Paragraph break between lines',
    glance: '< or > beside the text',
    needsText: false,
    draw: 'A < or > beside the text, its tip between two lines: one stroke, or two lines meeting at the tip.',
    keep: [
      'A tip in the middle of a line is unclear and is ignored.',
      'Followed by tagged text, the text becomes a paragraph of its own there.',
    ],
  },
  {
    id: 'insert-paragraph',
    name: 'New paragraph',
    glance: '< or > between paragraphs',
    needsText: true,
    draw: 'A < or > in the space between two paragraphs. Then, as the very next thing, write the new paragraph beside the text and tag it.',
    keep: ['The text becomes a textbox of its own; paragraphs below move down to make room.'],
  },
  {
    id: 'brackets',
    name: 'Brackets',
    glance: '+ or ○, then [ text ] - no lasso',
    needsText: true,
    draw: 'Write the new text, then a [ before it and a ] after it, each in one stroke, one right after the other. Then, left of the [, a + for a new paragraph right there, or a small circle for the text of the mark you drew right before the words. Manuscript puts a dot beside the + or the number in your circle and at the mark.',
    keep: [
      'The mark goes right before the words, or between the words and the brackets; the circle is as big as a number circle.',
      'Brackets without a sign, or a circle without a mark: the text waits under To decide.',
      'Wait a moment after the sign: write on once the dot or the number is there. Turn it off in Settings → Diagnostics → Calm tagging.',
    ],
  },
];

/** The keys under the overview. */
export const MARK_HELP_KEYS = {
  text: 'Mark the text, write the new words beside the textbox right after it, lasso only those words and tap Insertion or Replacement.',
  numbers: 'Grey numbers connect new words to their mark; Manuscript puts them there a moment after you tap. You never write them.',
};

export const REVIEW_HELP: HelpBlock[] = [
  {
    title: 'Manuscript',
    text: 'The Manuscript button in the note toolbar reads every mark on the page. Strokes away from any textbox are your own handwriting and are left alone.',
  },
  {
    title: 'The page',
    text: 'The Review shows one page at a time as it will read after Apply: new text bold, swapped words italic, ✎ for handwriting not read yet, words beside removed text underlined. Right after the text one column of signs: per change the number of its tagged text as on the note, or a small picture of its mark; the note signs for comments and images. A full page gets smaller, but not below a readable size; what still doesn’t fit is in a second part of the page: “▾ Below” and “▴ Above” turn between them. At the bottom ‹ 3 / 12 › turns every page, ‹ Edits › goes to the previous or next page with changes or something to decide. Note › at the top shows the page in the note.',
  },
  {
    title: 'The panel',
    text: 'Tap a sign or a line to open its change in the panel over the right side; × closes it, ‹ › go through the page, and › on the last one goes on to the next page with edits. On a line with several changes, their signs at the top of the panel switch between them. Adjust… holds the fine tuning: where it goes, start and end, capitals, punctuation; Apply there keeps it, Cancel goes back.',
  },
  {
    title: 'Tagged text',
    text: 'Manuscript reads tagged handwriting in the background right after you tag it, so its text is usually there when the review opens. In the panel the handwriting is shown above “Read as” and its text: tap the text to correct it right there, then Done. Long handwriting shown small has “Show larger”: it opens beside the panel, as large as on the page if there is room, and opens by itself while you type; a tap closes it. Read again asks the recognition once more.',
  },
  {
    title: 'To decide',
    text: 'What needs your decision is listed under the page’s text, “To decide on this page”, each with its sign and the whole text of tagged handwriting, and Apply page leaves it. Tap one to open it in the panel: a numbered mark whose place stayed open (Adjust… moves it, then Here), tagged text with a ? (Pick a mark on this page, Insert right here, Draw a mark in the note, or keep it as a Comment or an Image), strokes that read as no clear mark (read them as one of the marks offered, Ignore, or Remove), and a comment or image on a page without a paragraph. Pick a mark on this page frames the marks the text can take (a deletion, a caret without text under To decide); tap one, check how the text will read, then Link. Draw a mark in the note: draw the mark (or lasso the one you drew), lasso only the mark and tap Insertion or Replacement within 5 minutes. A change whose place the Review is unsure of has a dashed sign and grey text until you tap “Looks right” in its panel.',
  },
  {
    title: 'Comments and images',
    text: 'Lasso handwriting beside the text and tap Comment or Image, then choose. A comment gets a speech bubble with C, an image a double square frame; neither has a number, and Apply never changes them. Each belongs to the paragraph beside it. Tap its sign on the page: Read a comment, correct it, choose its paragraph with ‹ ›, tick it Done, or Use as text to make it tagged text again; for an image choose Before or After its paragraph. Drop takes the sign off; the handwriting stays. Images are written to the file in a later version.',
  },
  {
    title: 'A comma, a space, a letter',
    text: 'Adjust… in the panel: ‹ › move an edge of the change by one character: one Place for an insertion, Start and End for a delete or replace, and for a swap the start of the first part, where the parts meet, and the end of the second part. The page shows the result as you go; Apply keeps it, Cancel goes back.',
  },
  {
    title: 'Not wanted',
    text: 'Drop… takes a mark or tagged text off the page without applying it; it asks in the panel first. For tagged text you keep your handwriting or erase it too.',
  },
  {
    title: 'Apply',
    text: 'Apply page applies the ready changes of the page shown (Apply all: of every page read); with nothing ready on the page, Next edits goes to the next page that has some; with Create a backup before changes on (Settings → Export), a backup of the pages is written first. Tagged text still being recognized stays on the page for another pass. Used marks, numbers and tagged handwriting are removed. What was done stands in a line above the buttons for a few seconds; when something went wrong, it stays until you tap ×.',
  },
  {
    title: 'Linked text files',
    text: 'A note imported with "Link to file" names its file (or "3 files") in the header; each file starts with its name as a title. The files follow every change Manuscript makes, unless “Update linked files after every change” is off in the Files tab (for all notes). With no marks waiting but the note changed - typed in a textbox, joined, moved - the button is Update file. A file changed outside since the last write is not overwritten: Files → Save as copy. Deleting a framed "kept as is" block asks before it leaves the file.',
  },
  {
    title: 'Paragraphs and contents',
    text: 'Tap in the left margin beside a paragraph: the panel shows its status (Open, Review, Final, kept at once) and its level (¶, #, ##, ###). A new level is checked first: edits waiting on its pages come first; Apply rebuilds those pages. ☰ at the bottom left opens the contents: files and headings with their page and the edits waiting; tap one to show its page. Everything below a heading “Set aside” or on a thinking page stays in the note and is never written to a file or exported.',
  },
  {
    title: 'Thinking pages',
    text: 'A page after your text to think something through, with links at its top to the sections it is about; it is never exported or written to a file. Start one from a comment (its panel: Move to a thinking page ›, once it is read), or tap in the left margin beside a heading or paragraph: New thinking page, Link to a thinking page…, or for a paragraph Move to a thinking page ›, which takes it out of the text. T1 in the left margin says a section has one. The Thinking tab lists them; set one to Archived when you are done, and its sign goes. Bring text back with NOTE’s lasso: copy, and paste it where it belongs.',
  },
  {
    title: 'Headings',
    text: 'A heading is a textbox starting with #, ## or ###, one given a level in the panel, or one under a NOTE title; without #s it has the default level (Settings → Layout). Level ¶ makes it a paragraph again. A NOTE title you made yourself becomes Manuscript’s when a new level or Clean up changes its page: the text stays as it is, Manuscript keeps the title from then on, and the file gets the heading with its #s. Clean up layout is in Settings → Layout.',
  },
  {
    title: 'Fonts',
    text: 'Manuscript finds the words under a mark by measuring the text in its textbox’s font, so it needs to read the font’s file. It can for Andika, the system font and your fonts in MyStyle/fonts. The fonts that come with the Supernote, such as 851tegakizatsu, sit in a folder plugins can’t read: marks on text in them would hit the wrong words, so they are ignored and listed under To decide, and the status line names the font. Copy the font file to MyStyle/Manuscript/fonts under the font’s name, or choose a readable font in Settings → Layout → Font for text. Andika (Install there) leaves more room between the lines for marks.',
  },
  {
    title: 'Something wrong?',
    text: 'Settings has the calibration and, under Diagnostics, Write Diagnostic Data: one file for a bug report.',
  },
];

/** Getting started, the first pages of the help (technical-design-release-readiness.md §5.1). */
export const GETTING_STARTED: StartBlock[] = [
  {
    title: 'What Manuscript does',
    text: 'Your text sits in textboxes in a note. You mark edits by pen as on paper, Manuscript reads the marks, shows every change, and applies the ones you want. Text files come in and go out through Files.',
  },
  {
    title: 'The buttons',
    text: 'Manuscript (note toolbar): the card - Review shows each page as it will read with its marks, applies them, and sets a paragraph’s status and level; Files imports, links and exports; Settings. Insertion or Replacement (lasso toolbar, handwriting only): makes the new words you wrote beside the textbox right after a mark that mark’s new text. Comment or Image (lasso toolbar): keep handwriting beside the text as a comment or an image. Textbox Tools (lasso toolbar, with textboxes selected): split, join, clean up.',
  },
  {
    title: 'The core marks',
    text: 'More marks - letters, spaces, punctuation, swaps, paragraphs - on the next pages.',
    marks: ['delete', 'replace', 'insert'],
  },
  {
    title: 'First steps',
    text: [
      '1. Get text into the note: Manuscript → Files → Import a text file, or type into a textbox. For more room between the lines, choose the font Andika in Settings → Layout first.',
      '2. Draw a mark onto the textbox, for example a line through a word.',
      '3. Right after it, write the new words beside the textbox, not on it.',
      '4. Lasso only the new words - not the textbox, not the mark - and tap Insertion or Replacement. A moment later the same number appears at the words and at the mark: that connects them.',
      '5. Open Manuscript, check the changes and tap Apply.',
      'Insertion or Replacement grey, or nothing tagged? The lasso holds more than your new words: lasso again, without the textbox and without the mark.',
    ].join('\n'),
  },
  {
    title: 'Keep the marks at hand',
    text: 'Put the cheat sheet of the marks on a page; move it with the lasso or erase it like any picture.',
    cheatSheet: true,
  },
  {
    title: 'Good to know',
    text: 'Your text is backed up before every change. Manuscript is developed on the A5 X; other devices are beta. Something wrong? Settings → Diagnostics → Write Diagnostic Data writes one file for a bug report.',
  },
];
