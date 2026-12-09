# Technical design: a pin for "Insert right here"

Status: built 2026-12-09 on `feature/place-here-pin`. Asked by Tilman 2026-12-09: after "Insert right here" the ring still showed "?", which says "no mark yet", although the text's place is decided.

## Decision

The "?" in the ring at tagged text becomes a **map pin** when the user chooses Insert right here (on the tag's "No mark found" card or under To decide). The ring stays; only what it holds changes, exactly as when Select mark puts a number for the "?". As text (a textbox from before drawn numbers, the Review's lists) the pin is "●", which shows on the A5 X.

## Design

- `domain/digitGlyphs.ts`: glyph `'●'` — the pin's outline (tip, round head) and a small ring in the head, both closed polygons.
- `domain/penEditTags.ts`: `PLACE_HERE_TEXT`; `penEditNumberText(number, here)` is the one place that says what a ring shows (number, "?", pin); `snippetSign(kind, box, number, here)`; `looksLikePenEditNumber` knows "●" (the guard for number textboxes that lost their `userData`).
- `supernote/penEditElements.ts` `setSnippetNumber(…, here)`: the existing "change what the ring says" (Select mark) also puts the pin; a textbox changes in place, drawn lines are drawn anew. `replaceSnippetSign` puts the pin back if a conversion from a here-entry fails (`fromHere`).
- `actions/sidemarkConvert.ts`: `placePenEditHere` moved here from `penEditReview.ts`; with `convertSidemark` it shares `changeWithSign` — the entry first, then the sign, the entry set back and an error if the sign can't change. `domain/penEditModel.ts` `placedHere(entry)` replaces `setPlaceHere(index, id)`.
- Labels: `RecognizedEditOperation.penEditHere` (new paragraphs from Insert right here, `markerAssembly.ts`), `ToDecideItem.here` (a here-entry whose place didn't work out); `rowMarker`, the To decide ring and the placeholders pass it to `penEditNumberText`.
- Select mark after Insert right here replaces the pin with the number (it clears `placement` already); if putting the mark's number fails, the pin comes back.

## Tests

`digitGlyphs.test.ts` (the pin drawn, closed, tip at the bottom), `penEdits2.test.ts` (text, guard, sign), `reviewLists.test.ts` (row marker), `fineMarks.test.ts` (`placedHere`), `noteCards.test.tsx` (the card calls the moved action).

## Device test

1. Tag handwriting with no mark before it → "No mark found" → Insert right here → the ring at the handwriting shows a pin, no "?".
2. Manuscript → Review: the new paragraph's row shows ●; Apply puts it in where the handwriting starts.
3. Tag another text without a mark, close the card → To decide → Insert right here → pin on the page.
4. A text inserted right here whose place doesn't work out (over a paragraph's text) → To decide shows ● and the reason; Select mark → its number replaces the pin.
