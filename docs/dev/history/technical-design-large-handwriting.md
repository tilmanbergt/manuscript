# Technical design: large handwriting stays readable (#94)

Handwriting shown beside the page (the Review's change panel and the Notes side) stays readable
when it is long, and a tap shows it at its real size. Requirements as agreed with Tilman in the
project thread, with the screen draft below (A today, B in the panel, C after a tap):

![Screen draft](images/large-handwriting-mockup.png)


- In the panel the picture takes the panel's full width and its height from its own proportions,
  up to about a third of the screen height. Short handwriting looks as it does today.
- When the picture is shown smaller than on the page, a line under it reads "⤢ Tap: real size".
- A tap on the picture shows it over the whole screen at the size it has on the page, from the
  top left; longer than the screen, it scrolls. A tap anywhere closes it; the panel is unchanged.
- The picture never reaches past the panel into the page text (the marked text stays visible).
- While "Read as" is being typed, the tap closes the keyboard and opens the overlay; the typed
  text stays. Tilman: unavoidable, fine.
- The same for the Notes side, which uses the same component.

## 1. Current state

`Handwriting` (`screens/manuscript/review/panel/changeParts.tsx`) draws the tag-time picture
(`Image`, `resizeMode="contain"`) or, without one, the stored strokes (`ui/StrokeDrawing`), both
in `styles.picture`: full width, fixed 80 dp high. Six lines of handwriting shrink to a strip.
The panel is about 30 % of the width (`pageFrame.ts`, `FRAME.panelShare`).

## 2. Size in the panel

- `handwritingFit(natural, boxWidth, maxHeight)` in a new `src/domain/handwritingFit.ts` (pure):
  `natural` is the handwriting's size in dp at real size; the result is `{width, height, shrunk}`.
  Height = `boxWidth × natural.height / natural.width`, at least `MIN_HEIGHT` (80, today's size)
  and at most `maxHeight`; `shrunk` is true when the drawn scale is below `SHRUNK_BELOW` (0.9) of
  real size. A picture with no size yet gets today's 80 dp box.
- Natural size: for a picture, `Image.getSize` (pixels) ÷ `PixelRatio.get()`; for strokes, their
  bounding box in page pixels ÷ `PixelRatio.get()` (helper beside `strokeSegments`, which already
  computes it). Page pixels map 1:1 to screen pixels on every Supernote (the page is the screen).
  The host's lasso picture is assumed to be at page resolution; `Handwriting` logs natural size and
  stroke bounds once per entry so the device test can confirm it.
- `maxHeight` = a third of the window height (`useWindowDimensions`), passed in by `Handwriting`.
- The box width comes from `onLayout` of the wrapping view; until it is known, today's 80 dp.

## 3. Real size overlay

- A small context `HandwritingZoom` (`src/ui/HandwritingZoom.tsx`): a provider holding the
  handwriting shown at real size (`{pictureUri} | {strokes}` plus its natural size, or none), and
  `open(...)` / `close()`. The provider renders the overlay as the last child of its own view,
  absolutely filling it, so it lies over everything the provider wraps.
- `ManuscriptScreen` wraps its whole content in the provider, so the overlay covers the page, the
  panel and the tab bar. No `Modal` (not used anywhere in the plugin; the host's window handling
  is unknown).
- Overlay: white, a top bar "Handwriting at real size" and "Tap to close ✕", then a vertical
  `ScrollView` with the picture (`Image` at natural width/height) or `StrokeDrawing` in a box of
  the natural size (its fit scale is then 1). Wider than the screen: fitted to the screen width
  (rare: a lasso is never wider than the page). A `Pressable` around the content closes on tap;
  a scroll gesture does not count as a tap.
- Opening calls `Keyboard.dismiss()`; the "Read as" field keeps its text, as it does today when
  the keyboard closes.
- The hint "⤢ Tap: real size" shows only when `shrunk`; the picture is tappable either way (no
  harm, and it shows the same picture).
- E-ink: no animation, one redraw when it opens and one when it closes.

## Files

New: `src/domain/handwritingFit.ts`, `src/ui/HandwritingZoom.tsx`,
`__tests__/domain/handwritingFit.test.ts`. Changed: `review/panel/changeParts.tsx` (`Handwriting`
sizes itself, hint, tap), `domain/strokeDrawing.ts` (exported bounds helper),
`screens/manuscript/ManuscriptScreen.tsx` (provider). Docs: the Review help (panel section),
`CHANGELOG.md` under Unreleased.

## Test plan

- Jest (`handwritingFit`): a short word stays 80 dp and not shrunk; six lines in a 300 dp panel
  grow to their ratio; a very tall snippet is capped at `maxHeight` and shrunk; unknown size gives
  80 dp; real size narrower than the panel is not shrunk. Stroke bounds helper: empty, one stroke,
  several.
- Device (steps in #94): tag one word and a paragraph of several lines; in Review the word looks
  as before, the paragraph fills the panel width and reads well, the hint shows; a tap shows it as
  large as on the page, a long one scrolls, a tap closes; the same while typing "Read as" (keyboard
  closes, text kept); the same in Notes; a change without a picture (strokes) behaves alike.

## Quality

Sizing is pure logic in `domain/` with tests; the UI only measures and renders. The overlay is
one reusable provider instead of a copy per screen. No new dependency, no file over the limit.

## Open points

- Whether the host's lasso picture is at page resolution: the log in §2 confirms it on the first
  device test; if not, the picture's natural size is scaled by the factor seen there.
