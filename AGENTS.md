# Repository Guidelines

## Project overview

This headless Windows worker combines observed Codex and Dot sessions into one Discord **Watching** activity (type 3). Use "Dot" in public examples. Remote activity requires a reporting source. Never infer work from a thread title or an open window.

Windows startup, trusted Codex hooks and scheduled Dot jobs depend on stable command paths. Keep the three commands at the root alongside the ESLint configuration. See [Root JavaScript modules](README.md#root-javascript-modules) for each caller and input contract.

## Architecture and data flow

- `main.mjs` delegates to `src/worker.mjs`. Each poll reads configuration and combines read-only SQLite history, optional app-server metadata, hook events and snapshots from `src/sources/`. Keep polls sequential.
- `src/activity.mjs` reconciles observations by hashed session ID. Native activity expires after three minutes. Snapshots and stop markers last seven minutes so a delayed monitor cannot revive a stopped turn with older evidence.
- `src/privacy/` resolves projects before `src/discord/card.mjs` formats the card. Pass view state between polls for elapsed time and button rotation. Keep rendering separate from RPC, image fallback and reconnect handling in `src/discord/`. Clear on idle.

## Privacy and compatibility

Only expose names and links backed by current public GitHub owner metadata and matching Git origin or exact trusted source/session/group mapping. Never trust feed labels or path basenames. On conflicting, expired or unavailable evidence, remove names and links while counting active unknown groups as `Private projects (N)`.

Keep prompts, paths, raw IDs and private names out of Discord, diagnostics and Git. Use local Discord IPC with a numeric application ID. No personal tokens, inbound listeners, Playing activities or custom status changes.

In PowerShell 7, `.\setup.ps1 install` starts `launch.vbs` and configures logon. `.\setup.ps1 hooks` generates entries for `hook.mjs`. Preserve existing hooks and require user review through `/hooks`.

Keep the historical feed source keys so Stop clears observations from earlier installations.

## Development and testing

Use Windows, Node.js 24+ and pnpm 10.33.0. There is no build step or runtime package dependency.

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm lint
pnpm typecheck
pnpm test
pnpm check
```

`pnpm check` runs `node main.mjs --check` without publishing. `pnpm start` runs the worker and needs `runtime/enabled` to keep polling. Use an isolated checkout for tests.

## Code conventions and QA

Write ES modules with four-space indentation and single quotes. Declare named JSDoc shapes in `src/contracts.mjs`, reuse them with `@import` and narrow external JSON from `unknown` before access. Keep `jsconfig.json` strict and both `@notmike101/eslint-config-js` and `@notmike101/eslint-config-jsdoc` passing with `--max-warnings 0`.

Add focused `node:test` regressions in `test/*.test.mjs`. Inject clocks and catalogue responses for expiry and privacy transitions. Use the mock named pipe in `test/rpc.test.mjs` for CLI, reconnect and idle clearing checks.

Update `config.example.json` and `config.schema.json` together. Keep local configuration, generated hooks, runtime files and artwork untracked. See `NOTICE` for GPL-3.0-only coverage of original code and docs, separate dependency terms and exclusions for pet artwork and third-party marks.
