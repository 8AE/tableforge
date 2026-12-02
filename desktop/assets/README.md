# Tableforge icons

The mark is a d20 over an anvil. The light icon is a black `#111111` mark on a white plate with a hairline `#D0D4DA` rim. The dark icon is the inverse: a white mark on a `#111111` plate with a `#2A2A2A` rim. Both were generated as a set (see "Regenerating"). They replace the earlier amber-on-navy artwork.

## Files in this folder

| File | Used by | Notes |
| --- | --- | --- |
| `icon.icns` | macOS DMG and zip (`electron-builder.yml` → `mac.icon`) | Light icon. 16 to 1024 px including @2x, with the macOS body, margin and soft shadow. |
| `icon.ico` | Windows installers (`win.icon`) | Light icon. 16, 24, 32, 48, 64, 128 and 256 px on a white rounded plate. |
| `icon.png` | Linux AppImage (`linux.icon`) | 1024 px light icon with 6% padding. |
| `icon-source.png` | Nothing at build time | 1024 px full-bleed white square, no transparency. Regeneration source. |
| `icon-dark.icns`, `icon-dark.svg` | **Not wired into the build** | Dark icon, kept for reference, docs and marketing. |

The web favicons are not here: they live in `public/` (`favicon.svg`, `favicon-32.png`, `favicon-16.png`, `apple-touch-icon.png`). Vite copies `public/` into `dist/`, `server.js` serves `dist/`, and `electron-builder.yml` packages `dist/**/*`, so the desktop app serves them too. The in-app mark is `src/components/LogoMark.jsx` (a copy of `design/logo/logo-mark.svg` filled with `currentColor`).

## macOS dark-appearance icons

electron-builder takes a single `.icns`, which is a single appearance, so only the light `icon.icns` ships. `icon-dark.icns` is not used by the build. A real macOS dark-appearance app icon (the one macOS swaps in automatically in Dark Mode) needs an Icon Composer `.icon` file or an asset catalog (`.xcassets` with dark appearance variants) compiled into `Assets.car`. That takes Xcode 26 or later on a Mac, plus electron-builder support for it, and is a possible next step.

## Known caveats

- `icon.icns` and `icon-dark.icns` were written by hand (PNG chunks `icp4` to `ic14`) because `iconutil` was not available. They parse in Pillow and `file` reports "Mac OS X icon", but they have not been opened on a Mac, and the macOS build with them has not been run.
- At 16 px the reduced mark reads as a hexagon over a bar with a horn spike. The d20 and anvil are clearer from 32 px up.
- Safari has historically ignored SVG favicons, so the PNG favicons and the apple-touch icon matter there. The light/dark switching favicon was checked in Chromium only.
- The app has a dark UI only. The in-app mark uses `currentColor`, so it follows the text colour if a light theme is ever added.

## Regenerating

Everything is generated from two vector masters, `design/logo/master-full.svg` (128 px and up) and `design/logo/master-reduced.svg` (64 px and below, no facet lines). The generator is `design/logo/src/build.py` with `geom.py` (shape geometry) and `svgs.py` (SVG assembly). It needs `cairosvg` and `Pillow`:

```bash
cd design/logo/src
pip install cairosvg pillow
python build.py   # (reproduces the shipped files byte for byte) writes ../final/: icon.png, icon-512.png, icon-source.png, icon.icns, icon-dark.icns, icon.ico, favicons, apple-touch-icon, SVGs
```

Then copy `icon.icns`, `icon.ico`, `icon.png`, `icon-source.png` (and optionally `icon-dark.icns`, `icon-dark.svg`) from `design/logo/final/` into this folder, and the favicon files into `public/`. The scripts are copied unchanged from the original design workspace; `build.py` writes to `../final`, so that folder appears next to `src/` when you run it (it is not committed).
