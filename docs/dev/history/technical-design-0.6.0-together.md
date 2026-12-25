# Technical design: 0.6.0 "Shape the text", how the parts fit

Status: proposal, nothing built. This note covers what the single designs don't: what they share, where they
collide and in which order to build. The scope itself is the milestone 0.6.0 on GitHub.

Designs: `technical-design-headings-and-layout-tab.md` (#108, #110, #111, #112, #119, #120),
`technical-design-thinking-pages.md` (#118, with #113), `technical-design-mark-readings.md` (#106),
`technical-design-pick-mark-in-review.md` (#115). Without a technical design: #109 (screens exist), #7 (requirements
agreed), #8, #97.

## 1. The thread of the release

One sentence for users: *headings stay headings and can be edited, comments move with their paragraph or grow
into thinking pages, and the text comes out as Markdown.* Headings, comments and thinking pages all rest
on a paragraph keeping its identity, so that comes first.

## 2. Shared code: build once

| Part | Needed by | Build it with |
|---|---|---|
| Insert of textboxes, titles, links in one helper, textboxes with their tag | #113, #118 | step 1 |
| `writtenHeadingText`: a heading carries its `#`s | #108, #119, Clean up, Markdown export (#7) | step 1 |
| `syncOwnElements` (titles, then links), goes on after a failed page and returns what failed | #111, #118, #119 | step 1: both designs change `titleSync` and `pageRewrite`, so this is one change |
| `looseHandwriting`: what is in the way | #112 (stray marks), #118 (our links), #109 (notes that move along) | #112; the others add their case |
| `EditableText` | recognized text, comments, headings (#119) | #119 |
| `erasePenEdits` | Drop, #118 | #118 |
| Aside area as parts with their own names | #118; later #77, #61 | #118 |

## 3. Where they touch each other

- **#109 and #118**: both read which paragraph a comment belongs to (`paragraphOf`). A comment turned into a
  thinking page no longer takes part in the layout; no order needed between the two.
- **#119 and #118**: the title of a thinking page is under a NOTE title too, so #119 comes first.
- **#110 and #118**: the Clean up option for titles doesn't cover links. They are always put right.
- **#7 and #118**: the export leaves out the aside area already. Its line "Set aside not exported" must
  name thinking pages.
- **#61 and #118**: #61 says of two dividers "the first wins"; with thinking pages several are normal. #61 has
  no screen since the Outline tab went and belongs with #77.
- **#8 and #118**: both turn a comment into a textbox. #8 follows, with the same steps.

## 4. Suggested order

1. **Identity and headings hold**: shared code of §2, #113, #108, #111, #112.
2. **Headings in the hand**: #119, #120, #110. First beta: useful by itself.
3. **Thinking pages**: #118. Second beta.
4. **Notes move along**: #109, after its device check of moving strokes, the one real unknown of the release.
   If strokes can't be moved well, 0.6.0 ships without it.
5. **Text out**: #7 with its technical design. Third beta, then release.

#79 (long tagged text is never recognized) is a bug with high severity and matters more with this release:
comments that grow into thinking pages are often long. Its cause should be known before step 3.

## 5. Suggested cuts

With thinking pages the milestone holds more than a release should. These don't belong to its sentence:

| Issue | Suggestion | Why |
|---|---|---|
| #106, #115 | 0.7.0 "Marks and tagging, refined" | recognition of marks, no shared code with the above |
| #97 | 0.7.0 | tagging; brackets already give a way to add a paragraph |
| #14, #62 | later | import and several files, no design yet |
| #61 | later, with #77 | no screen to put it on |
| #8, #17 | after #7, next release | both build on the Markdown export |
| #9, #63, #35 | next to any step, not required for the release | small and independent |
