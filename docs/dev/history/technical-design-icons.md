# Technical design: Plugin and toolbar icons

Status: built for 0.3.0 (branch `feature/icons`).

## 1. Requirements as decided

- The plugin gets its own icon in the plugin list: **"ms" in typewriter letters, the s struck
  through by a slash** as the one-letter mark is drawn.
- The **Manuscript** button in NOTE's toolbar uses the same "ms" icon.
- **Textbox Tools** (lasso): a textbox split in two, the new upper box dashed.
- **Insertion or Replacement** (lasso): a V drawn with a confident pen, its legs curving inward,
  with the number's ring and "1" between them.
- **Comment or Image** (lasso): the signs these get on the page, a speech bubble with "C" and the
  double frame.
- Black lines, no grey or colour meaning (e-ink), drawn in the spirit of the help pictures.

## 2. Current state before

All four buttons used one generic 48 px puzzle icon (`assets/icon.png`); `PluginConfig.json`
`iconPath` was empty, so the plugin list showed the Supernote's default.

## 3. Design

- `scripts/icons.mjs` holds the five drawings as SVG on a 96 × 96 grid and renders them with
  resvg into `assets/icons/` (RGBA PNG, transparent ground): `plugin.png` at 96 px, the toolbar
  icons at 48 px as before. Sizes and the script's hash go to `assets/icons/icons.json`;
  `node scripts/icons.mjs --check` is part of `npm run check`, as for the cheat sheet. The PNGs
  are committed, so a build needs no font or renderer.
- "ms" is drawn from Courier Prime Bold (`@fontsource/courier-prime`, dev dependency, SIL Open
  Font License): only its outlines go into the PNG, no font file is bundled. The "1" and "C" use
  Noto Sans, as the help pictures do.
- `index.js` registers each toolbar button with its icon; `PluginConfig.json` `iconPath` is
  `assets/icons/plugin.png`, which `buildPlugin.ps1` / `buildPlugin.sh` copy into the package and
  point at (their existing `Copy-IconAndUpdatePath`).
- `assets/icon.png` is deleted.

## 4. Test plan

- Jest: nothing new (no logic). `npm run check` covers that the icons exist and are current.
- Device: the plugin list shows "ms"; NOTE's toolbar shows "ms" for Manuscript; the lasso
  toolbar shows the split textbox, the V and the bubble with the frame, sharp at their size.

## 5. As built

As designed. The plugin icon's size (96 px) is not documented by the SDK; if the plugin list
shows it blurred or cut, the size in `ICONS` is the one place to change.
