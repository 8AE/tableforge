# Tableforge icons

The mark is a d20 over an anvil. The light icon is a black `#111111` mark on a white plate with a hairline `#D0D4DA` rim. The dark icon is the inverse: a white mark on a `#111111` plate with a `#2A2A2A` rim. Both were generated as a set (see "Regenerating"). They replace the earlier amber-on-navy artwork.

## Files in this folder

| File | Used by | Notes |
| --- | --- | --- |
| `icon.icon/` | macOS app icon (`electron-builder.yml` → `mac.icon`) | Apple Icon Composer bundle with a light and a dark appearance. See "macOS icons" below. Not packaged into `app.asar`. |
| `icon.icns` | **Not used by the build now.** Kept as the fallback | Light icon, hand-written. 16 to 1024 px including @2x. Point `mac.icon` back at it to build without Xcode 26. |
| `dock-light.png`, `dock-dark.png` | Runtime Dock icon swap on macOS (`desktop/dockIcon.js`) | 512 px macOS-style icons (rounded container with padding), from `icon-mac-1024.png` and `icon-mac-dark-1024.png`. Packaged into `app.asar`. |
| `icon.ico` | Windows installers (`win.icon`) | Light icon. 16, 24, 32, 48, 64, 128 and 256 px on a white rounded plate. |
| `icon.png` | Linux AppImage (`linux.icon`) | 1024 px light icon with 6% padding. |
| `icon-source.png` | Nothing at build time | 1024 px full-bleed white square, no transparency. Regeneration source. |
| `icon-dark.icns`, `icon-dark.svg` | **Not wired into the build** | Dark icon, kept for reference, docs and marketing. The dark app icon now comes from `icon.icon/`. |

The web favicons are not here: they live in `public/` (`favicon.svg`, `favicon-32.png`, `favicon-16.png`, `apple-touch-icon.png`). Vite copies `public/` into `dist/`, `server.js` serves `dist/`, and `electron-builder.yml` packages `dist/**/*`, so the desktop app serves them too. The in-app mark is `src/components/LogoMark.jsx` (a copy of `design/logo/logo-mark.svg` filled with `currentColor`).

## macOS icons

There are two separate things. Neither has been seen on a Mac by anyone on this project.

### 1. The app icon: `icon.icon/` (Icon Composer, macOS 26 and later)

`mac.icon` points at `desktop/assets/icon.icon`, an Icon Composer bundle: `icon.json` plus `Assets/mark.png` (the mark as one flat layer). The background is white in light mode and `#111111` in dark mode, and the mark is `#111111` in light and white in dark (`fill-specializations` in `icon.json`). electron-builder 26.2 or later compiles it with Xcode's `actool` into `Assets.car`, sets `CFBundleIconName` to `Icon`, and also takes the `icon.icns` that `actool` generates for the app bundle and the DMG.

What a CI run on a macOS 26 runner (Xcode 26.6) verified for the built universal app bundle: `Assets.car` exists, `CFBundleIconName` is `Icon`, `CFBundleIconFile` is `icon.icns`, and `assetutil --info` lists the icon with `NSAppearanceNameAqua`, `NSAppearanceNameDarkAqua` and `ISAppearanceTintable` renditions. The check is the "Verify macOS app icon" step in `.github/workflows/desktop-builds.yml`.

What is **not** verified: how the icon looks in Finder, the Dock, Launchpad or in macOS dark mode, because nobody here has a Mac. The look comes from `actool` and macOS 26 (Liquid Glass), not from the artwork in this folder. Expect macOS to add its own rounded square, shadow and glass highlights, and to use `Assets.car` only on macOS 26 and later; older macOS uses the generated `icon.icns` (light only). The old hairline rim is gone, because Icon Composer does not take one. The tinted appearance is derived by macOS. A Mac check of the icon in light, dark and tinted modes is still to do.

The build needs Xcode 26 or later (`actool`) on the macOS machine, plus electron-builder 26.2 or later (this repo uses 26.18.1, which needs Node 22.12 or later). `macos-latest` on GitHub Actions currently has Xcode 26.6. On a Mac with an older Xcode, set `mac.icon` back to `desktop/assets/icon.icns` in `electron-builder.yml`.

### 2. The running Dock tile: `dock-light.png` and `dock-dark.png`

On macOS, `desktop/dockIcon.js` calls `app.dock.setIcon()` with the light or dark PNG at startup and whenever `nativeTheme` reports an `updated` event, so the Dock tile of the **running** app follows the system appearance. It does nothing on Windows and Linux, when a file is missing, or if anything throws. The files are read through `fs`, so the path inside `app.asar` works.

This changes the Dock icon of the running app only. It does not change Finder, Launchpad, the DMG or the `.app` icon: those use the bundle icon from part 1. When the app is quit, the Dock shows the bundle icon again. The decision logic is unit tested (`test/dockIcon.test.js`); the real `setIcon` call has not been run on a Mac. On Linux it was checked that a real Electron `nativeImage` loads the PNG from inside `app.asar`.

If the bundle icon (part 1) and the Dock PNGs look different on macOS 26, that is expected: the Dock PNGs are plain pre-rendered images, while the bundle icon is rendered by macOS.

## Known caveats

- `icon.icns` and `icon-dark.icns` were written by hand (PNG chunks `icp4` to `ic14`) because `iconutil` was not available. They parse in Pillow and `file` reports "Mac OS X icon", but they have not been opened on a Mac. The macOS build no longer uses either of them (it uses the `actool`-generated icns from `icon.icon/`), so they are only a fallback and reference.
- `icon.icon/icon.json` was written by hand from the documented format (there is no Icon Composer here). `actool` accepted and compiled it in CI, but nobody has opened it in Icon Composer.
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

`icon.icon/Assets/mark.png` is `icon-source.png` turned into a white layer whose alpha is the mark (alpha = how dark each pixel is). Then copy `icon.icns`, `icon.ico`, `icon.png`, `icon-source.png` (and optionally `icon-dark.icns`, `icon-dark.svg`) from `design/logo/final/` into this folder, and the favicon files into `public/`. The scripts are copied unchanged from the original design workspace; `build.py` writes to `../final`, so that folder appears next to `src/` when you run it (it is not committed).
