# Technical design: 0.6.0 "Shape the text", how the parts fit

Status: all steps of §4 are built on `release/0.6.0`, waiting for the device test. This note covers what the single designs don't: what they share, where they
collide and in which order to build. The scope itself is the milestone 0.6.0 on GitHub.

Designs: `technical-design-headings-and-layout-tab.md` (#108, #110, #111, #112, #119, #120),
`technical-design-thinking-pages.md` (#118, with #113).
Screens of all parts: https://claude.ai/artifact/WHnq9Kbyc1zWQe1AGSK4NN.

## 1. The thread of the release

One sentence for users: *headings stay headings and can be edited, and a comment or a paragraph can
grow into a thinking page.* Headings and thinking pages both rest on a paragraph keeping its identity, so
that comes first.

## 2. Shared code: build once

| Part | Needed by | Build it with |
|---|---|---|
| Insert of textboxes, titles, links in one helper, textboxes with their tag | #113, #118 | step 1 |
| `writtenHeadingText`: a heading carries its `#`s | #108, #119, Clean up; later the Markdown export (#7) | step 1 |
| `syncOwnElements` (titles, then links), goes on after a failed page and returns what failed | #111, #118, #119 | step 1: both designs change `titleSync` and `pageRewrite`, so this is one change |
| `looseHandwriting`: what is in the way | #112 (stray marks), #118 (our links); later #109 | #112; #118 adds its case |
| `EditableText` | recognized text, comments, headings (#119) | #119 |
| `erasePenEdits` | Drop, #118 | #118 |
| Aside area as parts with their own names | #118; later #77, #61 | #118 |

## 3. Where they touch each other

- **#119 and #118**: the title of a thinking page is under a NOTE title too, so #119 comes first.
- **#110 and #118**: the Clean up option for titles doesn't cover links. They are always put right.
- **#7 and #118**: the export leaves out the aside area already. Its line "Set aside not exported" must
  name thinking pages.
- **#61 and #118**: #61 says of two dividers "the first wins"; with thinking pages several are normal. #61 has
  no screen since the Outline tab went and belongs with #77. Setting a paragraph aside is part of #118
  ("Move to a thinking page ›").
- **#8 and #118**: both turn a comment into a textbox. #8 follows, with the same steps.

## 4. Suggested order

1. **Identity and headings hold**: shared code of §2, #113, #108, #111, #112. Steps 1 and 2 of the thinking
   pages design are part of this, except `erasePenEdits`.
2. **Headings in the hand**: #119, #120, #110. First beta: useful by itself.
3. **Thinking pages**: #118, with "Move to a thinking page" last. Second beta, then release.

## 5. Moved out (Tilman, 2026-12-25 and 26)

- To 0.7.0: #106, #115 and #97 (marks and tagging) and #7 (Markdown export).
- To later: #109 (comments and images move with their paragraph; until then Clean up leaves them in
  place, as today), #8 and #17 (build on the export), #14, #62, and #61 (goes with #77).
- #79 (long tagged text not recognized) hasn't occurred again and counts as fixed.
- #9, #63 and #35 stay: small and independent, next to any step, not required for the release.
