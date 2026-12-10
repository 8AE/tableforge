<p align="center">
  <img alt="Tableforge: D&D table display for DMs and players" src="docs/banner/banner-light.png" width="800">
</p>

# Tableforge

Tableforge is a virtual tabletop for Dungeons & Dragons that runs in the browser or as a desktop app. The **DM portal** builds and controls the board, and the **player viewer** is a fullscreen display that shows only what the players can see. You can put the player view on a TV or table screen and run the game from your own screen.

## What it can do

**Boards and maps**
- Square-grid boards (5 ft cells) or 50 ft hex boards for ship and air combat, with adjustable cell size, grid color and line thickness.
- Upload a background image, then scale, move and fade it.
- Import Dungeon Scrawl `.ds` saves and Inkarnate `.ink` backups, including saved walls and doorway gaps, with optional estimated lights and blockers. See the import guides: [Dungeon Scrawl](docs/dungeon-scrawl.md), [Inkarnate](docs/inkarnate.md) and [5e.tools](docs/5etools-imports.md).
- Create several boards in a project and publish the active one to the player view.

**Tokens and monsters**
- Place and edit tokens, including standard 5 ft and 50 ft hex tokens, with your own artwork.
- Keep a searchable token library with quick stats (CR, AC, HP, size, vision, source).
- Search monsters in the 5e.tools bestiary or the Open 5e API and save them to the library.
- Create a campaign from a 5e.tools adventure book, with every map selected by default.
- Put tokens on the player layer or the DM-only layer, and show or hide them.

**Lighting and vision (D&D 5e)**
- Set a world light level (bright, dim or darkness), then add carried lights, placed lights, cone lights and magical darkness.
- Walls and closed doors block light and sight. Wall overlays are visible only to the GM. Players see door icons unless lighting is on and fog or darkness blocks the party's view.
- Give tokens darkvision, blindsight, truesight, Devil's Sight or tremorsense.
- The player screen is shaded by what the party can actually see, and **Party vision** chooses which tokens they see through.

**Tools**
- Pan and zoom, measure with a ruler, and draw freehand notes or square, circle, rectangle and cone shapes.
- Right-click menus, copy and paste, undo and redo, and keyboard shortcuts (press `?` in the app).
- Zoom the player display up to 1000% and rotate it in 90-degree steps for a table-mounted screen.

## Getting started

Tableforge needs Node 22.12 or later (Vite 7 requires it).

To run Tableforge in its own window, see [Desktop app and development](#desktop-app-and-development).

```bash
npm install
npm run host
```

Then open:

- DM portal: `http://127.0.0.1:5173/`
- Player viewer: `http://127.0.0.1:5173/?view=player`

Other devices on the same network can use the host machine's LAN address with the same port.

Hiding is done in the browser, not enforced by the server. Anyone who can reach the host can read the whole campaign, so don't treat the player view as secret.

Create or open a project in the DM portal first, because the player viewer only shows a board once one is published.

To build and preview a production version:

```bash
npm run build
npm run preview
```

Projects are saved on the host, one folder per project with a `project.json` and its uploaded images and audio. Server mode uses `./data`. The packaged desktop app uses `%APPDATA%/Tableforge/data` on Windows, `~/Library/Application Support/Tableforge/data` on macOS and `~/.config/tableforge/data` on Linux. Copy that folder to move projects.

New to the app? The [DM tutorial](docs/tableforge-dm-tutorial.pdf) walks through a first session.

## Desktop app and development

### Run the desktop app

Use Node 22.12 or later and npm. Install Electron and electron-builder with the other dev dependencies using `npm install` or `npm ci`.

```bash
npm install
npm run build
npm run desktop:start
```

Build first to create `dist/`, which the desktop server serves. When you launch the app, Electron opens a window and starts the server on `127.0.0.1`, using port 3000 or the next free port. Set `TABLEFORGE_DESKTOP_PORT` to choose a different starting port.

With the packaged app, you'll find `data/` and `theme.json` in the [Tableforge userData folder](#getting-started). When you run from source, look in Electron's default `userData` folder (`~/.config/Electron` on Linux).

### Build installers

Install dependencies as shown above, then build the web files:

```bash
npm run build
```

Run the script for your build machine's OS. Find the packages in `release/`.

- Windows: `npm run desktop:dist-win` builds an x64 NSIS installer and a portable `.exe`. The config supports x64 and arm64.
- macOS: On a Mac, run `npm run desktop:dist-mac` for a universal `.dmg` and `.zip`.
- Linux: Run `npx electron-builder build --linux AppImage --x64 --publish never` (the CI command) to build the x64 AppImage in `release/`. `npm run desktop:dist-linux` also targets a `.deb`, which fails because `package.json` lacks an author email.

For an unpacked app in `release/`, run `npm run desktop:build` after the web build.

On macOS, use Xcode 26 or later for the Icon Composer bundle. With older Xcode, point `mac.icon` to `desktop/assets/icon.icns` in `electron-builder.yml`. See the [desktop icon notes](desktop/assets/README.md).

The notarization step runs only when you set `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`.

### Auto-updates

Desktop builds check GitHub Releases for updates after launch. Windows installer builds and the Linux AppImage install updates in place. If you use an unsigned macOS build from CI, a portable Windows build or a `.deb` build, the app gives you a link to the release page. Set `TABLEFORGE_DISABLE_UPDATES=1` to disable update checks.

For development, `npm run dev` starts the Vite dev server and `npm test` runs the tests. Built with React, Vite, Express and Electron.
