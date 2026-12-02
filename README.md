# Tableforge

Tableforge is a browser-based Dungeons & Dragons table display with two synchronized modes:

- **Dungeon Master portal** for building and controlling the board.
- **Player viewer** for a fullscreen table display that only shows player-visible content.

The app is designed to run on one host machine. Projects are stored on that host in `data/projects.json`, and connected browsers use the host API so players and DMs on other machines see the same project data.

## Features

- Create standard 5 ft square-grid boards or 50 ft hex-grid boards for large-scale ship and air combat.
- Configure board cell width, cell height, and cell pixel size.
- Set each board’s grid color and line thickness, and show or hide the grid independently in DM and player views under **Board Setup → Board Settings → Grid appearance**. Hiding the grid keeps snapping and measurements active.
- Navigate with a Hand tool, drag gestures, wheel/trackpad scrolling, and pointer-centered zoom; fit the board with one click.
- Resize or hide the DM sidebar, and open the keyboard shortcut reference from the header.
- Upload a board background image and adjust its scale and opacity.
- Keep a board background image fitted to the full board size as tile dimensions change.
- Move the board background image on its own background layer.
- Resize the board background image by dragging it in background edit mode.
- Create, rename, delete, and open projects that contain saved boards. Project names must be unique.
- Create multiple saved boards and publish the active board to the player viewer.
- Import Dungeon Scrawl `.ds` saves directly into a new campaign or as a new board, including map artwork, embedded images, light-blocking walls, interactive doors, and saved radial lights.
- Import Inkarnate `.ink` offline backups with their original map image and grid, saved room walls and doorway gaps, and optional estimates for tree/rock blockers and torch/fire lights.
- Place and move tokens on the active board grid, including standard 5 ft tokens and dedicated 50 ft hex tokens. Clicking with the token tool asks whether to create a new token or place one from the library on that cell.
- Drag tokens smoothly by their center under the cursor, then snap to the nearest valid cell on release. Off-center clicks select without moving; Escape cancels a drag.
- Edit selected tokens, including color and uploaded token artwork.
- Open a project-wide searchable token library with quick stats (CR, AC, HP, size, vision, source) for each saved token, edit tokens in a dedicated popup, and import them onto any board in the project.
- Search monsters from the 5e.tools bestiary (including custom locally hosted base URLs) or the public Open 5e API, review their stats, and save them into the project token library.
- Create a campaign from a 5e.tools adventure book or add a book to an existing campaign, with every DM and player map selected by default and an option to exclude individual maps.
- Give tokens D&D 5e senses (darkvision, blindsight, truesight, Devil's Sight) and carried light with a bright radius plus dim light beyond it (torch, lamp, lantern, candle and light-spell presets). **Party vision** marks the tokens the players see through.
- Duplicate or delete tokens and drawings from the right-click menu in the DM view.
- Enable board lighting with a 5e **World light** (bright daylight, dim twilight or darkness), place lights and magical darkness, manually reveal lit areas, draw light-blocking walls, and preview player visibility in the DM view.
- The player screen follows the 5e rules for what the party can see: areas they see in bright light are unshaded, dim light (lightly obscured) is shaded darker, and darkness (heavily obscured) is hidden. Darkvision sees dim light as bright and darkness as dim, in grey. Magical darkness stops light and darkvision; only truesight, blindsight and Devil's Sight see into it. Tokens are shaded the same way, and creatures in darkness the party can't see are hidden.
- Assign tokens to the player layer or DM-only layer.
- Toggle token visibility.
- Measure distance with a draggable ruler using the active board scale.
- Draw freehand annotations.
- Draw, move, recolor, hide, and reveal annotations.
- Manage tokens and drawings from collapsible DM sidebar lists.
- Draw square, circular, rectangular, and cone area shapes with measurements.
- Move and delete light-blocking walls.
- Open a fullscreen-friendly player display at the same time as the DM portal.
- Zoom the player display up to 1000% and rotate it in 90-degree increments for table-mounted screens.
- Use keyboard shortcuts for copy, paste, undo, and redo in the DM portal.

## Lighting (D&D 5e)

Board lighting follows the 5e *Vision and Light* rules. Turn it on under **Board Setup → Lighting**.

- **World light** sets the light level for the whole board: *Bright light* (daylight, even a gloomy day), *Dim light* (twilight, dawn, a brilliant full moon) or *Darkness* (night, an unlit dungeon).
- **Lights** shed bright light to a radius, then dim light for an *additional* distance. A torch is 20 + 20 ft, a lamp 15 + 30 ft and a candle 5 + 5 ft; the presets cover the PHB light sources and light spells. Set carried lights on a token, and add placed lights or **magical darkness** (the Darkness spell, 15 ft by default) under **Board Setup → Light Sources**. Walls and closed or locked doors block light and sight. Magical darkness spreads around corners.
- **Cone lights.** A light can be a cone with a facing, set in compass degrees where 0 is up the board and 90 is right. The **Bullseye lantern** preset is a 60 ft cone of bright light plus 60 ft more dim. A 5e cone is as wide at any point as it is long from its tip, so it's 53.13° wide. Placed lights take a cone width and facing too. Tableforge tokens have no facing of their own, so a token's facing is set next to its carried light.
- **Senses**: every token sees normally where there is light. *Darkvision* sees dim light as bright and darkness as dim, in grey, within its range. *Blindsight* and *truesight* perceive normally within range, including in magical darkness. *Devil's Sight* sees normally in dim light and in normal or magical darkness to 120 ft. Magical darkness can't be lit, and darkvision can't see into it.
- **Tremorsense** senses where creatures within range are without seeing them. Those creatures show on the player screen as a plain ripple marker that doesn't name them. Tremorsense doesn't light up or reveal the map. The marker is always one cell wide and centred on the creature, so it doesn't show the creature's size, and it carries only the label "Unseen creature sensed nearby". Simplifications: every creature counts as touching the ground (flying, burrowing and ethereal creatures aren't modelled, so hide those yourself), and walls and closed doors block tremorsense, the same as sight. By the rules tremorsense can work through a shared floor, so a creature on the far side of a wall may really be sensed; Tableforge keeps it blocked so that it never reveals what is behind walls.
- **Invisible** creatures (a token setting) can only be seen by *truesight* within range. Light and DM reveal areas don't help. *Blindsight* and *tremorsense* still sense where they are, which shows the same anonymous marker. The DM sees invisible tokens faded with a dashed outline. A player's own invisible token still shows on their screen. Without board lighting, invisible creatures are simply hidden from players.
- **Light and darkness spells.** Placed lights, magical darkness and carried lights can have a spell level. The presets set it for you: Light and Dancing Lights are cantrips, Continual Flame is 2nd level and Daylight is 3rd. Magical darkness defaults to 2nd level, the Darkness spell. When a light spell's area overlaps a darkness spell's area, the spell descriptions decide the winner: Darkness (2nd level) dispels the light from any spell of 2nd level or lower, so it always beats Light, Dancing Lights and Continual Flame. Daylight (3rd level) dispels darkness from a spell of 3rd level or lower. The list order never matters for those. The dispelled spell stops working, but it isn't deleted, and its panel says what dispelled it.
  - Where those two descriptions don't decide (for example a 4th level darkness against Daylight), the higher level spell wins. Only if the levels are also equal does the spell later in the Light Sources list win. Carried spell lights count as older than placed ones, and two lights of the same kind never dispel each other.
  - A GM-layer or invisible creature's light spell neither lights nor dispels anything until the party can see the spot where that creature stands or, for invisible creatures, truesight (the token itself is still never drawn for GM-layer creatures; a party member's own spells always count). A hidden Daylight can't remove a Darkness the players are looking at.
  - A spell's area is a sphere: a darkness spell's radius, and a light spell's bright radius (or its whole radius if it has no bright light). Walls and cone shapes are ignored for this check.
  - Light that isn't from a spell, such as a torch, is never dispelled. It just can't light magical darkness.
- **What players see.** By default the player screen is shaded from the combined view of every token on the player layer with **Party vision** on. One character's darkvision or Devil's Sight lights up the screen for the whole table. Areas the party sees in bright light are unshaded, dim light is shaded darker, and darkness is hidden. Tokens are shaded the same way. Creatures the party can't see are hidden. DM reveal areas always show.
- **Per-player vision.** Under **Board Setup → Lighting → Party vision**, choose *Each player sees from their own tokens*. Then set **Player** on each party token to the name of the player who controls it. Open each player's screen with `?view=player&player=Name`, or pick the name in the **Seeing as** box at the bottom of the player screen. That screen is shaded only from that player's tokens, and it only shows the creatures those tokens see or sense. Party tokens always show on every screen, so players know where their friends are. A screen with no player picked, like a shared table display, shows the whole party's view.
  - Tableforge has no player accounts: the player name is just a label in the URL, and anyone can pick any name. Real per-player privacy needs sign-in and a server that only sends each player what they can see. The next point explains why.
- **Ranges** are circles measured from the centre of a token, so diagonals use real distance: 8 cells diagonally is 56.6 ft and counts as inside 60 ft. A spot exactly at the range counts as inside. For a token larger than one cell, the range grows by half of the extra size (2.5 ft for Large, 5 ft for Huge). That way its darkvision or torch reaches as far past the edge of its space as a Medium creature's does.
- **GM-layer tokens** are never drawn on the player screen. A light they carry only shows once the party can see the token (or it's in a reveal area), so hidden GM tokens don't give themselves away.
- **Imported monsters** keep their darkvision, blindsight, truesight and tremorsense, but don't share their sight with the party. Moving a monster to the player layer won't give the party its vision until you tick **Party vision** on it.
- **Not secure fog of war.** Hiding happens in the browser. The player screen loads the whole campaign from `GET /api/projects`. Its page also contains the shapes of the visible lights and magical darkness zones, including lights carried by GM-layer tokens once they show. A player who opens the developer tools can see everything, including invisible and hidden creatures and the other players' views. The page doesn't draw or name invisible creatures, and sensed creatures show only an anonymous fixed-size marker (both have tests, including while a creature fades out). Other hidden things, such as creatures in darkness, GM-layer tokens and the light and darkness shapes, are covered only by this client-side caveat, and the campaign data the page loads still includes everything. Lighting is for presentation at the table, not for keeping secrets.
- **Browsers.** The lighting tests run in Chromium (the engine the desktop app uses), Firefox and WebKit (Safari's engine), and they compare the rendered shading with the rules engine pixel by pixel. The desktop app was checked once by hand, not in the automated suite: Electron 28.3.3 under xvfb on Linux with a throwaway profile, comparing sampled cells of its player screen with the rules engine. The macOS and Windows builds and packaged installers weren't run.

### What's new in 1.12.1

**Release note (1.12.1):** The desktop app now updates itself. A few seconds after it opens, Tableforge checks GitHub for a newer release, downloads it in the background while you keep playing, and shows **Restart to install**. Nothing restarts until you click, and the update also installs the next time you quit. Your campaigns are not touched. See [Automatic updates](#automatic-updates) for which builds can do this. Copies older than 1.12.1 have no updater, so install 1.12.1 by hand once; every release after it arrives in the app.

### What's new in 1.12.0

**Release note (1.12.0):** Cone lights (bullseye lantern), tremorsense, invisible creatures, Daylight dispelling Darkness (spell levels on light and darkness), and an option for each player screen to see only from that player's own tokens. Older campaigns look exactly as before. None of the new settings are on until you set them.

### Upgrading saved campaigns (1.11.0)

**Release note (1.11.0):** Lighting now follows D&D 5e: bright, dim and dark light, darkvision, blindsight, truesight, Devil's Sight and magical darkness. The player screen is shaded by what the party can see. Saved token vision and light values convert automatically, as described below; check tokens on boards that use lighting.

Older boards stored a "bright vision" and "dim vision" reveal distance per token, plus a vision type label. They also stored a light's dim value as its *total* radius. Boards and tokens are converted automatically when a campaign loads, and only boards with lighting turned on look different:

- **Token lights** keep their look: bright stays, and dim becomes the distance beyond bright, so 20/40 becomes 20 + 20.
- **A single vision distance becomes darkvision** of that range. This is the common case: the token library's "Vision feet" and monster imports both stored the darkvision value. Darkvision in darkness is dim and grey under 5e.
- **A split vision** (bright less than dim, for example 30/60) on a party token becomes a **carried light** with the same reach. The old setup meant "sees clearly to 30 ft and dimly to 60 ft", which 5e models as light, not darkvision. Turning it into darkvision would make everything in range grey. GM-layer tokens never gain light this way; they get darkvision.
- **"Normal" and "Low light"** vision types get no darkvision. Low light isn't a 5e sense.
- The old values are kept on the token, and the token panel shows what each became so you can adjust it. A token set to Normal or Low light whose vision distance stood in for a torch now sees only what's lit; give it a torch.

## Getting Started

Install dependencies:

```bash
npm install
```

Run the local host server:

```bash
npm run host
```

Open the DM portal:

```text
http://127.0.0.1:5173/
```

Open the player viewer:

```text
http://127.0.0.1:5173/?view=player
```

Other devices on the same network can use the host machine's LAN address with the same port.

Build for production:

```bash
npm run build
```

Preview the production build:

```bash
npm run preview
```

## Usage Notes

- Use **Import Dungeon Scrawl (.ds)** on the project home screen, in the board drawer, or under **Board Setup**. Save your map with **File → Save** in [Dungeon Scrawl](https://app.dungeonscrawl.com/), choose the `.ds` file, review the preview, then import. A separate PNG export is not required.
- Dungeon Scrawl imports support the current save format and standard square grids. Each cell becomes a 5 ft Tableforge cell. For a save containing several maps, select the map to import. The importer explains unsupported layers before saving; procedural hatching, brush strokes, custom fonts, and advanced textures may look different. See [format and compatibility notes](docs/dungeon-scrawl.md).
- Use **Import Inkarnate (.ink)** in the same places. Download an offline backup from your Inkarnate map's menu, choose it here, then review the blue saved walls and gold estimated blockers/lights. Estimates can be disabled. The backup's embedded image includes its stamps, textures, shadows and filters; no separate image export or Inkarnate login is needed. See [Inkarnate import notes](docs/inkarnate.md).
- Dynamic lighting is enabled by default for imported dungeons. Saved light sources illuminate rooms and walls block sight. If the source map contains no lights, add a token with vision or disable lighting in the import dialog to show the whole map. **Board Setup → Light Sources** controls light colours, bright and dim radii, and positions.
- Imported artwork is stored as a local PNG in the campaign, while walls, doors, and lights remain editable board data. Campaign export/import includes these assets. Existing boards remain available after removal of the standalone dungeon builder; its old library files are left on disk.
- The DM must create or open a project before the player viewer shows a board.
- The DM starts on the project home screen, opens one project at a time, and can return home with **Project home**.
- Projects are saved on the host machine in `data/projects.json`.
- Existing boards use the standard 5 ft square grid. New boards can be created as either 5 ft square grids or 50 ft hex grids from the board drawer.
- Use **Create from 5e.tools campaign** on the project launcher, or **Import from 5e.tools** inside an open project, to select a book and import its chosen DM and player maps as boards.
- For a local 5etools installation, enter its site root (for example `http://localhost:5050/`). Map and bestiary artwork is saved in the campaign. Import feedback shows each attempt's time and error code. Campaign imports contain maps; adventure text and encounters are not included. See [5etools import and troubleshooting notes](docs/5etools-imports.md).
- 50 ft hex boards render hexagon outlines and are intended for ship combat, air combat, and other large-scale scenes.
- 50 ft hex tokens are a separate token type and occupy one 50 ft hex cell by default.
- Use **Show active board to players** in the DM portal to transition the player viewer to a different board.
- DM-layer tokens are visible in the DM portal but hidden from the player viewer.
- DM-layer drawings can be prepared privately and later moved to the player layer or revealed.
- Player-layer drawings and tokens are visible in the player viewer when not hidden.
- The player viewer uses the same scroll, drag-to-pan, modifier-scroll zoom, and zoom/fit toolbar as the DM board, with zoom up to 1000%. Use **Navigation** in its header to show or hide the toolbar.
- Player boards start fitted to the viewport. **Fit** / **0** keeps them fitted when the screen or rotation changes; manual zoom preserves the chosen scale. With the board focused, **+ / −** zoom.
- In fullscreen, the player header hides until the pointer reaches the top of the screen or a header control receives keyboard focus. Navigation remains available.
- Player door actions use a stationary primary click or tap; dragging across a door pans the board. Right-click opens navigation actions only.

## Board Navigation

- Choose **Select (V)** to move objects and drag a selection box; use **Hand (H)** to drag the board.
- Hold **Space** and drag, or drag with the middle or right mouse button, to pan with any tool. In the lighting reveal tool, right-drag continues to hide an area.
- Scroll or use two-finger trackpad gestures to pan; **Shift+scroll** pans horizontally.
- Hold **Alt**, **Ctrl**, or **Cmd** while scrolling to zoom at the pointer.
- Use the bottom-right controls to zoom, reset to 100%, or fit the board. With the board focused, **+ / −** zoom and **0** fits.
- Right-click an object for grouped selection actions, or empty board space for navigation. Menus support arrow keys and Escape.
- Press **B** to hide or show the sidebar. Its resize handle also accepts Left/Right arrow keys and Home to restore the default width.
- Click the header keyboard icon or press **?** to open the shortcut reference. Shortcuts do not edit the board while typing or using a dialog.

## Keyboard Shortcuts

- Select / Hand / Token / Draw / Measure / Lighting: `V` / `H` / `T` / `D` / `M` / `L`
- Move selected objects: arrow keys
- Duplicate selection: `Cmd+D` / `Ctrl+D`

- Copy selected token or drawing: `Cmd+C` / `Ctrl+C`
- Paste copied token or drawing: `Cmd+V` / `Ctrl+V`
- Delete selected token or drawing: `Delete` / `Backspace`
- Undo: `Cmd+Z` / `Ctrl+Z`
- Redo: `Cmd+Shift+Z`, `Ctrl+Shift+Z`, or `Ctrl+Y`

## Tech Stack

- React
- Vite
- Lucide React icons
- Express for the local host API and project storage
- Browser `BroadcastChannel` for local tab sync
- Electron and electron-builder for the desktop wrapper and native packages

## Desktop Application Developer Guide

Tableforge includes an Electron desktop wrapper in `desktop/`. The wrapper launches the existing Express server as a background process, waits for `GET /api/health`, and then loads the local app from `http://127.0.0.1:<dynamic-port>`.

### Prerequisites

- Node.js v18 or v20.
- npm dependencies installed with `npm install`.
- Linux packaging: `build-essential`, `fakeroot`, and `dpkg` packages are recommended for local `.deb` builds.
- macOS packaging: Xcode Command Line Tools are required. Install them with `xcode-select --install`.
- Windows packaging: run from Windows for the most reliable NSIS and Authenticode signing flow.

### Local Development

Build the web client once before starting Electron:

```bash
npm run build
npm run desktop:start
```

The Electron app chooses a free port starting at `3000`, passes it to `server.js` as `PORT`, and stores desktop data in the current user's OS application data directory. To request a different first port:

```bash
TABLEFORGE_DESKTOP_PORT=3100 npm run desktop:start
```

Chrome Developer Tools are available from the **View** menu, `Ctrl+Shift+I` on Windows/Linux, or `Cmd+Option+I` on macOS.

### Packaging

Build the web client before packaging:

```bash
npm run build
```

Create an unpacked desktop build for inspection:

```bash
npm run desktop:build
```

Build native installers for the current target family:

```bash
npm run desktop:dist-win
npm run desktop:dist-mac
npm run desktop:dist-linux
```

Build all configured x64 targets:

```bash
npm run desktop:dist-all
```

Configured outputs are Windows NSIS and portable `.exe` packages for x64/arm64, macOS DMG and ZIP universal packages, and Linux AppImage plus `.deb` packages for x64. electron-builder also writes `latest*.yml` update metadata beside them (see [Automatic updates](#automatic-updates)). Production icons should be placed in `desktop/assets/` before release packaging. Building needs Node 22.12 or later (electron-builder 26). The macOS app icon is an Icon Composer bundle (`desktop/assets/icon.icon`, light and dark), which needs Xcode 26 or later on the Mac that builds it; see `desktop/assets/README.md`.

### Code Signing

macOS signing and notarization support is configured in `electron-builder.yml`. Set these environment variables when building signed macOS releases:

```bash
CSC_LINK=/path/to/developer-id.p12
CSC_KEY_PASSWORD=certificate-password
APPLE_ID=apple-id@example.com
APPLE_APP_SPECIFIC_PASSWORD=app-specific-password
APPLE_TEAM_ID=TEAMID1234
```

Windows Authenticode signing can use electron-builder's standard certificate variables:

```bash
CSC_LINK=/path/to/windows-cert.pfx
CSC_KEY_PASSWORD=certificate-password
```

### Automatic updates

The desktop app uses [`electron-updater`](https://www.electron.build/auto-update) against this repository's GitHub Releases. `desktop/updater.js` holds the logic (no Electron imports, unit tested in `test/desktopUpdater.test.js`); `desktop/main.js` wires it to the real updater and to the window; the update card is `src/components/UpdateNotice.jsx`.

- **On launch** the app waits about four seconds after the window opens, then checks. A failed launch check (offline, GitHub rate limit, no feed) is silent and never delays or blocks the app.
- **Manual check:** **Help → Check for Updates…** (app menu on macOS), or **Check for updates** under the version at the bottom of the project launcher.
- **Flow:** *Update available* → *Downloading* (progress, size, speed) → *Ready to install* with **Restart to install** / **Later**. **Later** leaves a small "Restart to install" chip, and the update installs when you quit.
- **Versions** are the release tags (`1.12.1`, no `v`). The version you are on shows at the bottom of the launcher and in the **Help** menu.
- **Which builds update themselves**

  | Build | Updates itself? | If not |
  | --- | --- | --- |
  | Windows installer (NSIS) | Yes, silently (no installer wizard). **Unsigned installers update too, but see the security note below** | n/a |
  | Windows portable | No | Shows the new version and a link to its release page |
  | macOS, signed and notarized | Yes | n/a |
  | macOS, **unsigned** (what CI currently produces) | **No.** macOS only installs updates for signed apps | Shows the new version and a link to its release page |
  | Linux AppImage | Yes (CI builds and publishes it, with `latest-linux.yml`) | n/a |
  | Linux `.deb` | No (CI does not build it) | Shows the new version and a link to its release page |

  If an automatic download or install fails for any reason, the card says so and links to the release page.
- **Restart behaviour:** **Restart to install** runs a silent install (`quitAndInstall(true, true)`), so Windows does not open the NSIS wizard. This matches what happens when the update installs on quit. Tableforge stops its local server first so the installer is not blocked by a file lock on Windows. If the install fails, the app keeps running: the server and window are brought back and the card says what happened.
- **Security note for unsigned Windows installers:** with no code-signing certificate, nothing checks who published an update. The updater only verifies the SHA-512 in `latest.yml` against the downloaded installer. Anyone who can write to this repository's releases can therefore push code to every Windows install that has updates on, until the installer is signed (`CSC_LINK` / `CSC_KEY_PASSWORD`, plus a `publisherName` in `electron-builder.yml` so the updater checks the publisher). Keep write access to releases tight until then. macOS and Linux have the same trust in the release, but macOS additionally refuses unsigned updates.
- **Release assets:** the release workflow builds the Windows installer, the macOS DMG and zip, and the Linux AppImage, and publishes them with `latest.yml`, `latest-mac.yml`, `latest-linux.yml` and the `.blockmap` files. The updater downloads the macOS zip, not the DMG. Don't delete these from a release or in-app updates stop working for it. To make macOS updates work, set the signing variables from **Code Signing** below in CI.
- **Cutting a release:** CI creates the release automatically when a commit with a new `package.json` version lands on `main` (the release job runs on a new version tag), so 1.12.1 is published when this change is merged. The release is created as a draft, all assets are uploaded, and only then is it published, so `/releases/latest` never points at a release that lacks the `latest*.yml` files.
- **Switches:** `TABLEFORGE_DISABLE_UPDATES=1` turns the updater off. `TABLEFORGE_UPDATE_FEED_URL=http://127.0.0.1:<port>/` points it at a local test feed instead of GitHub. Only loopback `http://` addresses without credentials are accepted; anything else is ignored. The feed file is read from that local server and can itself name artifact URLs, so treat the feed as local and under the control of whoever sets the variable. Development runs (`npm run desktop:start`) never check unless a feed is set. **Help → Check for Updates…** in a build where updates are off says so in the update card.

### Known limits of the update feature (1.12.1)

- The contents of `latest.yml` and `latest-mac.yml` are unverified. Only `latest-linux.yml` was generated and used (in a real Linux AppImage update run); CI builds the Windows and macOS packages but only uploads artifacts from `main`.
- The macOS and Windows runtimes are untested: the Windows silent-install and file-lock handling, the macOS signing probe and the Squirrel.Mac path never ran.
- The `--mac dmg zip --universal` zip name (`Tableforge-<version>-mac-universal.zip`) and the artifact upload globs are unverified until the first release from `main`.
- There are no component tests for `UpdateNotice` or `useDesktopUpdates`; the update logic itself is covered in `test/desktopUpdater.test.js`.
- Copies older than 1.12.1 have no updater and need one manual install.

### Data Portability

Browser/server mode stores projects in the repository `data/` directory. Desktop mode stores projects and uploaded assets in the OS application data directory:

- Windows: `%APPDATA%/Tableforge/data`
- macOS: `~/Library/Application Support/Tableforge/data`
- Linux: `~/.config/Tableforge/data`

Copy this `data` directory to move projects between desktop installs. Each project is stored as a folder containing `project.json` and its uploaded image/audio assets.

## Future Backend Ideas

This prototype is ready for a real multiplayer backend when needed. Useful next steps would be:

- Persist boards in a database.
- Add authenticated DM/player sessions.
- Support multiple campaigns and saved scenes.
- Add asset libraries for maps and tokens.
- Add initiative tracking and fog of war.
