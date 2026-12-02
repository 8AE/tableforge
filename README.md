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
- Walls and closed doors block light and sight.
- Give tokens darkvision, blindsight, truesight, Devil's Sight or tremorsense.
- The player screen is shaded by what the party can actually see, and **Party vision** chooses which tokens they see through.

**Tools**
- Pan and zoom, measure with a ruler, and draw freehand notes or square, circle, rectangle and cone shapes.
- Right-click menus, copy and paste, undo and redo, and keyboard shortcuts (press `?` in the app).
- Zoom the player display up to 1000% and rotate it in 90-degree steps for a table-mounted screen.

## Getting started

Tableforge needs Node 22.12 or later (Vite 7 requires it).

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

Projects are saved on the host, one folder per project with a `project.json` and its uploaded images and audio. Server mode uses `./data`. The desktop app uses `%APPDATA%/Tableforge/data` on Windows, `~/Library/Application Support/Tableforge/data` on macOS and `~/.config/Tableforge/data` on Linux. Copy that folder to move projects.

New to the app? The [DM tutorial](docs/tableforge-dm-tutorial.pdf) walks through a first session.

## Desktop app and development

The Electron wrapper in `desktop/` starts the local server and opens the app in a window. Build the client first (`npm run build`), then run `npm run desktop:start`. Package with `npm run desktop:dist-win`, `npm run desktop:dist-mac` or `npm run desktop:dist-linux`. Code signing is configured in `electron-builder.yml`.

Desktop builds check GitHub Releases for updates after launch and install them in the app. Windows installers and the Linux AppImage update in place. The macOS builds from CI are unsigned, so Mac users get a link to the release page instead of an in-place update, and so do portable and `.deb` builds. Set `TABLEFORGE_DISABLE_UPDATES=1` to turn this off.

For development, `npm run dev` starts the Vite dev server and `npm test` runs the tests. Built with React, Vite, Express and Electron.
