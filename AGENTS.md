# Agent rules

Each rule is paired with what enforces it. `npm run lint` and `npm test` run in CI (`.github/workflows/checks.yml`) on pull requests and on pushes to `main` and `feature/**`.

| Rule | Enforced by |
| --- | --- |
| No dead code: delete unused functions, imports and variables instead of leaving them for the next change to copy. | `no-unused-vars` in `eslint.config.js` (`npm run lint`) |
| Anything `server.js` or `desktop/` imports at runtime must be packaged: list it under `files` in `electron-builder.yml`, and keep imported packages in `dependencies`. | `test/packagedFiles.test.js` (`npm test`) |
