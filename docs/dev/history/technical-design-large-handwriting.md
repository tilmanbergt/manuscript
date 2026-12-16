# Technical design: large handwriting stays readable (#94)

Handwriting shown beside the page (the Review's change panel and the Notes side) stays readable
when it is long, and a tap shows it larger beside the panel. Requirements as agreed with Tilman in the
project thread. The first draft (below: A today, B in the panel, C a full-screen overlay) was
changed on the canvas "Handschrift groß zeigen (#94)": the larger picture is there to check the
reading or type the text, so the panel stays fully visible and usable and the keyboard opens
below the picture.

![First screen draft](images/large-handwriting-mockup.png)

As decided:

- In the panel the picture takes the panel's full width and its height from its own proportions,
  up to about a third of the screen height. Short handwriting looks as it does today.
- When the panel shows it below 80 % of its real size, a tap on it, or on "Show larger" under it,
  opens a box left of the panel: aligned to the panel's left edge and the top, only as large as
  the picture, at most at real size (100 %), smaller only when the room left of the panel or the
  upper part of the screen is not enough. The page stays visible left of and below the box.
- A tap on the box, or "Show smaller", closes it. The panel is never covered.
- The box opens by itself when "Read as" is being typed and the picture is below 80 % in the
  panel, and closes when typing ends (Done or Cancel). The keyboard opens below it.
- The same for comments on the Notes side, which use the same component.

## 1. Current state

`Handwriting` (`screens/manuscript/review/panel/changeParts.tsx`) draws the tag-time picture
(`Image`, `resizeMode="contain"`) or, without one, the stored strokes (`ui/StrokeDrawing`), both
in `styles.picture`: full width, fixed 80 dp high. Six lines of handwriting shrink to a strip.
The panel is about 30 % of the width (`pageFrame.ts`, `FRAME.panelShare`).

## 2. Sizes: one pure function for both places

`src/domain/handwritingFit.ts` (pure, Jest-tested):

- `fitHandwriting(natural, room, maxScale)`: the largest size of `natural` (dp at real size) that
  fits `room` keeping the proportions, at most `maxScale` × real size; returns
  `{width, height, scale}`. Used for the panel and for the box, so both scale the same way.
- `panelFit(natural, panelWidth, maxHeight)`: the panel's picture box. Height from the ratio at
  full width, at least `PANEL_MIN_HEIGHT` (80, today's strip, so short words look as before), at
  most `maxHeight`; `scale` is the scale of the picture drawn contained in that box. No natural
  size yet: today's 80 dp box.
- `ZOOM_BELOW = 0.8`: the box is offered when the panel's `scale` is below it.
- `PANEL_HEIGHT_SHARE = 1/3` and `BOX_HEIGHT_SHARE = 0.55` of the window height: the box stays in
  the upper part so the keyboard fits below it.
- Natural size in dp: a picture's pixels (`Image.getSize`) or the strokes' bounds in page pixels
  (`boundsOfFlatLists`, `domain/geometry.ts`, plus the drawing's padding) divided by
  `PixelRatio.get()`: page pixels are screen pixels on every Supernote. Tag-time pictures are the
  lasso picture, bracket texts' pictures are cut from the page at page resolution
  (`TextboxMetrics.cropPng`); the first device test checks the lasso picture with one log line
  (natural size, pixel ratio) per shown picture.

## 3. Components

- `src/ui/HandwritingZoom.tsx` (UI only, no actions):
  - `HandwritingArt`: draws a picture (`Image`, contained) or strokes (`StrokeDrawing`) in a given
    box. Used by the panel and the box: one drawing path.
  - A small context: `HandwritingZoomArea` provides `useHandwritingZoom()` (`shown`, `open`,
    `close`) and renders its children plus, when open, the box: absolutely placed in the
    children's parent, `top: 0`, `right` = the panel's width, width and height from
    `fitHandwriting` (room: the space left of the panel, `BOX_HEIGHT_SHARE` of the window). A
    header line "Handwriting · 78 %" and "Tap to close"; a tap anywhere on it closes it. Without
    an area (any other screen) `useHandwritingZoom()` returns null and nothing is offered.
- `Handwriting` moves from `changeParts.tsx` into its own file
  `screens/manuscript/review/panel/Handwriting.tsx` (it loads strokes and now measures): it
  measures its width, gets the natural size, sizes itself with `panelFit`, and when below
  `ZOOM_BELOW` makes the picture tappable with "Show larger" / "Show smaller" under it. A new
  prop `editing` opens the box when typing starts and closes it when typing ends; unmounting (another
  change, panel closed) closes a box it opened.
- `ReviewTab.renderPanel` wraps the panel in `HandwritingZoomArea` with the frame's `panelX` and
  `panelWidth`; it covers changes, To decide items and the Notes side, which all render there.
  `PenText` and `NoteSide`'s comment pass `editing` on.
- E-ink: no animation; one redraw when the box opens and one when it closes.

## Files

New: `src/domain/handwritingFit.ts`, `src/ui/HandwritingZoom.tsx`,
`screens/manuscript/review/panel/Handwriting.tsx`, `__tests__/domain/handwritingFit.test.ts`.
Changed: `review/panel/changeParts.tsx` (Handwriting moved out, `editing` passed on),
`review/ReviewTab.tsx` (the area), `NoteSide.tsx` (`editing` for comments),
`domain/markHelp.ts` (the panel help), `CHANGELOG.md`.

## Test plan

- Jest (`handwritingFit`): a short word keeps the 80 dp box and is not offered larger; six lines
  in a 300 dp panel grow to their ratio, capped at the max height, offered larger; the box never
  goes above 100 %, fits the room left of the panel and the height share, keeps the proportions;
  unknown size gives today's box.
- Device (steps in #94): a word looks as before with no "Show larger"; a long text fills the panel
  width, "Show larger" opens the box top right at the panel, at most real size, page visible left
  and below; tap closes; typing "Read as" opens it by itself, the keyboard below, Done closes it;
  the same for a comment in Notes and a change drawn from strokes.

## Quality

Sizing is one pure function in `domain/` with tests, used for both the panel and the box; one
drawing component for both places; the box is one area component instead of a copy per panel.
No new dependency; `changeParts.tsx` gets smaller.

## Open points

- The lasso picture's resolution: the log in §2 confirms it on the first device test.

## As built

As designed above. `__tests__/ui/handwriting.test.tsx` covers the component with the area: a
short word offers nothing, "Show larger" opens the box at the room's scale and never above
100 %, typing "Read as" opens it and ending closes it, unmounting closes it.
