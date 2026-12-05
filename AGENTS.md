# Agent rules

Each rule is paired with what enforces it. `npm run lint` and `npm test` run in CI (`.github/workflows/checks.yml`) on every push and pull request.

| Rule | Enforced by |
| --- | --- |
| No dead code: delete unused functions, imports and variables instead of leaving them for the next change to copy. | `no-unused-vars` in `eslint.config.js` (`npm run lint`) |
