# Codex Discord Presence

Independent Windows utility. This project is unaffiliated with OpenAI and Discord. The source tree excludes artwork, account configuration and application identity. Use your own application and only artwork you have permission to display.

A Windows background process publishes one Watching activity over Discord Desktop's local named pipe. No listening socket, web server, UI, bot token, user token or additional npm packages. Requires Node 24+ with node:sqlite and PowerShell 7 for setup. Each six-second poll updates only changed content. Idle clears this process's card and disconnects.

## One-time setup

1. In the [Discord Developer Portal](https://discord.com/developers/applications), use an application you control or create one with the desired public display name. Copy only its numeric Application ID from General Information. No bot, OAuth secret or invite is needed.
2. From this directory copy config.example.json to config.json if absent. Set applicationId as a quoted string. Leave gitSource, verifiedRemote and githubOwner unset or empty for anonymous reporting. Run `node main.mjs --check` for a local aggregate with no Discord connection.
3. Optionally set art.working and art.parallel to authorized public HTTPS image URLs or lower-case Discord app asset keys. Set art.fallback to a static key for missing choices. Avoid signed URLs, personal hosts, tracking identifiers and private art. Discord receives the configured URL. The worker never uploads art. Parallel means more than one observed session. Both choices can be static or animated. Neither selection nor timing mirrors a desktop renderer. For rejected external media, configure art.fallback and art.parallelFallback with static application keys. The worker tries the corresponding still, then plain text, and retries the original after five minutes. An accepted proxy reference alone cannot guarantee rendering.
4. Run `.\setup.ps1 install` in PowerShell 7. This starts the hidden worker now and creates the current user's CodexDiscordPresence startup shortcut. The hidden WScript launcher restarts on failure. The worker reads local configuration every poll. After changing Node's installation path rerun install.
5. To stop and remove startup, run `.\setup.ps1 stop`. Allow a poll plus any pending RPC timeout for clearing. Stop leaves optional user-installed hooks and local configuration intact. Remove only the corresponding entries from hooks.json if used. No Discord sharing preference is changed.

### Privacy and coverage

Only current positive public catalogue matches can supply names and links. Legacy publicProjects path labels are ignored. All other directory keys group into **Private projects (N)**. Multiple worktrees may count separately. Missing hook directories share one anonymous bucket. No title, command, tool payload, path, session ID or project hash goes to Discord. The Discord application name, counts, approved labels, optional art, and process ID for RPC are visible to Discord.

The optional, version-dependent local adapter opens thread_history_1.sqlite and state_5.sqlite under CODEX_HOME or ~/.codex read-only. It selects active-turn metadata, item timestamps and working directories only. It ignores archived, superseded and completed turns and expires evidence after three minutes. Long silent runs can disappear. Interrupted runs can linger until expiry. Unsupported schemas fail closed and leave hooks usable. Health transitions are recorded in runtime/health.json. This file is not a heartbeat.

### Optional lifecycle hooks

Run `.\setup.ps1 hooks` to generate hooks.local.json. With authorization, merge its hooks into the corresponding arrays of CODEX_HOME/hooks.json, preserving other hooks. If none exists, copy the generated file as hooks.json. Review and trust the entries in Codex using /hooks. See [Codex hooks](https://developers.openai.com/codex/hooks/). Regenerate and review after moving Node or this directory.

Hook stdin can contain sensitive content. The hook reads it in memory, writes only hashed session and directory keys, event time and active flag to runtime/events, and produces no output. These hashes are pseudonyms, not secrets. Protect local file access. The running worker removes event files older than one day. Stop and SessionEnd supersede older evidence. Tool events refresh activity. Both adapters use the same session digest to deduplicate.

### Dot and remote sessions

Only locally observable events count. A cloud conversation alone produces no local signal here. For an already trusted external aggregator, set remote to true and atomically replace runtime/remote.json with a snapshot like `{"time":1790000000000,"sessions":3,"projects":2}`. Use current Unix milliseconds. Only counts are consumed. The producer must exclude local duplicates and deduplicate remote hosts before exporting. The count-only remote.json input always stays anonymous. A future, stale or invalid snapshot is ignored. This project neither installs a remote collector nor opens a network endpoint.

## Development

Use Node 24 or newer and the pnpm version in package.json. The worker itself has no package dependencies. Both shared ESLint presets apply to application code, commands, tests and configuration. ESLint 9 matches the import plugin's published peer range. The development-only TypeScript checker verifies JavaScript against the shared JSDoc types in [src/contracts.mjs](src/contracts.mjs) without emitting files. External JSON starts as unknown and is checked before use.

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm lint
pnpm typecheck
pnpm test
```

### Root JavaScript modules

Windows startup, trusted Codex hooks and scheduled Dot jobs call the three commands below by path. Keep those paths stable and ship the commands with `src/`. They locate runtime files relative to the installation, even when called from another directory. ESLint discovers its own configuration at the project root.

| File | Caller | Inputs and behavior |
| --- | --- | --- |
| [main.mjs](main.mjs) | `launch.vbs`, setup and operators | `node main.mjs` runs the worker while enabled. The launcher retries a nonzero exit after 15 seconds while enabled. `--check` prints aggregate JSON without connecting to Discord. `--project-key <directory>` prints a local grouping digest. Other arguments, including a missing directory after `--project-key`, fall through to worker startup. |
| [hook.mjs](hook.mjs) | Codex lifecycle hooks generated by `setup.ps1 hooks` | Reads one JSON event on stdin, e.g. `{"session_id":"demo","hook_event_name":"Stop"}`. Optional `cwd` supplies project context. Child agents are ignored. Malformed input and write failures are silently ignored so the hook cannot veto a turn. |
| [feed.mjs](feed.mjs) | Dot and [authorized producers](#dot-and-other-authorized-producers) | `active` and `stop` use `CODEX_THREAD_ID`. Only `active` uses the caller's working directory for grouping. `snapshot` reads JSON with `source`, `time` (Unix milliseconds) and `sessions` on stdin. An empty array clears that source. Rejection prints `Presence snapshot rejected` to stderr and exits 1. |
| [eslint.config.mjs](eslint.config.mjs) | ESLint via `pnpm lint` | Exports the flat configuration combining the JavaScript and JSDoc presets with Node globals. Ignores `runtime/**`. The lint script enforces zero warnings. |

### Implementation

| Location | Responsibility |
| --- | --- |
| `src/worker.mjs` | Process lock, polling, health and graceful shutdown |
| `src/sources/` | SQLite history, hook events, snapshots and app-server reads |
| `src/observations.mjs`, `src/activity.mjs` | Evidence lifetime, identity and session reconciliation |
| `src/privacy/` | Origin checks, public catalogue and anonymous grouping |
| `src/discord/` | Card formatting, image recovery, IPC and safe diagnostics |
| `test/` | Isolated Windows integration and unit tests |

The [settings schema](config.schema.json) provides editor guidance for the [example](config.example.json). Runtime checks still handle missing or invalid input. The Dot helper preserves its historical on-disk source key so Stop can clear reports created before an upgrade.

### Verification

Tests use temporary fixtures and redirect the child worker to an isolated named pipe. See [operational handoff](HANDOFF.md).

Discord documents [external GIF, animated WebP and AVIF support](https://docs.discord.com/developers/discord-social-sdk/development-guides/setting-rich-presence#setting-assets) and [desktop RPC](https://docs.discord.com/developers/topics/rpc). Artwork uploaded to the app is static. Client animation settings and rendering can vary.

### Existing Codex app server

When the standard Windows Codex CLI and control socket are present, the worker tries `codex app-server proxy`. It calls [thread/loaded/list and thread/read](https://developers.openai.com/codex/app-server/) for up to 50 loaded threads without turn history. The metadata response may include a preview. Only runtime active/idle status, hashed identifiers and hashed directories survive the read. No thread is resumed, started or subscribed to. The adapter never starts a server. When unavailable, it retries after two minutes and the other readers continue. Set observeServer to false to disable this adapter. Sessions outside that server still need local records, trusted hooks or the aggregate feed.

## Dot and other authorized producers

The worker also reads runtime/feeds locally by default. Set feeds to false to disable this. No service listens for inbound requests. Run these from the actual working directory on the attached Windows machine. The helper uses CODEX_THREAD_ID from the current task environment. It fails closed if that identifier is missing.

```powershell
# Set $PresenceDir to the installation directory first.
node "$PresenceDir\feed.mjs" active
# Refresh while actual work continues, at least every five minutes.
node "$PresenceDir\feed.mjs" stop
```

A producer with an authoritative session list may instead pipe one complete JSON snapshot per source to `node feed.mjs snapshot`. Use UTC Unix milliseconds for time. Use stable opaque identifiers of 1 to 128 letters, digits, dots, underscores or hyphens. A group represents a single project. Omitted groups share an unknown bucket. Exclude private text, project names, paths and credentials. For example, the following illustrates the input shape with fictional IDs and a placeholder timestamp.

```json
{"source":"host-a","time":0,"sessions":[{"id":"s1","group":"p1"},{"id":"s2","group":"p1"}]}
```

Only hashes, a possible invalid-origin flag and time reach disk. The worker merges duplicate session IDs with hook and history observations. Replacing a source with an empty sessions array clears that source. Other independent evidence remains valid. Monitor snapshots and the active helper expire after seven minutes, allowing a five-minute poll and two minutes of jitter. Active native hooks, history evidence and the separate legacy remote.json count file expire after three minutes. Stop and SessionEnd clear matching older observations at the next poll and remain effective for seven minutes to prevent old snapshots from resurfacing. Expired files are ignored and removed after one day. Separate producers should share project keys to avoid counting the same directory twice. Snapshot projects remain anonymous unless verified as described below. Do not also include the same sessions in remote.json, which lacks any identity for deduplication. The snapshot reader is automatic. A producer must observe genuine work to supply updates. A timer alone is insufficient.

## Artwork provenance

For a worked example, the built-in Null Signal pet (ID `null-signal`) uses OpenAI CDN file `null-signal-spritesheet-v4.webp`, 1536 by 1872 pixels. After visually inspecting the 192 by 208 cells, we used zero-based row 7 column 2 for the smiling laptop pose (`null-working`) and row 1 column 2 for the running pose (`null-parallel`). Each still has transparent padding and nearest-neighbor scaling to 672 by 672. The asset keys are examples for an application you control. The [optional activity loops](https://github.com/notmike101/codex-discord-presence/releases/tag/null-signal-loops-v1) are separate release attachments for personal Discord display. The OpenAI artwork remains subject to its own rights. No license is granted here. Keep art and local settings out of Git.

The monitor can compare `active_pet_id` from the Pets connector with the approved selection on each poll. The Windows worker has no direct connector access. Selection refresh is not currently wired into the monitor. On a change, disable stale art and map only approved assets for that ID. Never publish a sprite sheet, an arbitrary feed URL or a signed download link. Session count selects the pose independently of desktop animation.

### Optional checkout check

Run `./allow-public.ps1 -Directory "D:\Example" -Repository "owner/example"` only for an independently known public repository. This diagnostic sends the explicitly supplied repository name to GitHub without credentials. It checks the exact checkout root, origin and public visibility without persisting a label.

## Automatic links to public repositories

Set githubOwner in the ignored configuration to the GitHub username whose public projects may be displayed. Only while there is relevant activity, the worker fetches the public repository list for that account over HTTPS without credentials. Requests contain the owner's public username and pagination, never a discovered repository or path. It fetches up to six pages. Cache lifetime is 90 seconds per fetched page to respect anonymous rate limits. A failed refresh immediately removes all labels and links until successful verification. Failures retry after two minutes. Visibility changes can take one cache lifetime plus a poll to appear. For immediate removal clear the mapping and githubOwner. There is no private GitHub API access.

A local project needs a conventional exact checkout with a simple .git/config origin on github.com. The worker matches a fingerprint against public GitHub metadata. Nested paths, missing metadata, linked worktrees and unrecognized remotes default to anonymous. Repositories omitted from the returned catalogue stay anonymous. The local hook stores only a hash of a matching-format origin. No Git executable or repository code runs during discovery.

The native app-server reader also checks thread.gitInfo.originUrl from thread/read with includeTurns disabled. When a checkout and reported origin disagree, automatic matching fails closed. Project titles, folder names and a Git repository flag cannot establish identity.

For an authorized monitor, set gitSource to its exact source name in local configuration. For each active session, pass gitInfo.originUrl from that same thread or from its exact verified checkout on the source host. Use a clean GitHub HTTPS or SSH origin only. Never include credentials, query strings, paths to local files, or a guessed origin. Pass the snapshot on stdin. A minimal fictional session looks like this.

```json
{"id":"s1","group":"p1","gitInfo":{"originUrl":"https://github.com/owner/example.git"}}
```

Prefer computing gitOrigin(originUrl) with src/privacy/github.mjs on the source host and sending its result as gitInfo.originFingerprint instead of originUrl. This is the lower-case SHA-256 hex digest of the normalized lower-case GitHub owner/name. Send only one form. The helper retains only a fingerprint of the origin. The worker accepts those fingerprints from the configured source only and resolves them against the owner's public GitHub catalogue. Labels and links come from GitHub. A source name is a local trust setting, not authentication. Restrict write access to the local user. Omit gitInfo when the host exposes no origin. Unsupported or private origins suppress prior mappings.

Without authoritative Git metadata, remote snapshots require a separate trusted mapping in verifiedRemote. The lookup key returned by remoteKey(entry) in src/privacy/projects.mjs binds the hashes of source, thread ID and project group. The local value contains repository (owner/name) and label (same name with preferred capitalization). Map only observations independently associated with the public repository. Feed text cannot set a label or URL. Conflicting mappings within one group fail closed. Both local and remote names must match current public metadata for automatic links.

### Discord card behavior

An example with three sessions across two public projects and the optional Null Signal artwork looks like this.

> **Watching Codex**<br>
> atlas | lighthouse<br>
> Codex · 3 active sessions · 2 projects<br>
> [atlas] [lighthouse]

The repository names above are fictional. The member list requests the state line through `status_display_type: 1`. The activity remains Watching (type 3). Set `art.nullSignal` to true only when using the matching poses to add the hover text **Null Signal · Running · 2 public projects**. A single session uses the laptop pose. Other images get a workload summary without pet branding. When a client rejects the extra display fields, the worker retries with a simpler Watching payload. Clients choose which fields they render.

[Discord activities](https://docs.discord.com/developers/events/gateway-events#activity-object-activity-structure) allow two buttons. One or two verified repositories keep their buttons. For larger sets the worker advances two places through the sorted names every minute, wrapping at the end. A change in public membership resets the rotation. When all names cannot fit, details prioritize the current pair and show an overflow count. Only a single public project with no anonymous groups gets a clickable details URL. The image and session count have no link targets.

Elapsed time starts when this worker first observes continuous activity. It resets after idle, a restart or an observation gap over 30 seconds. It measures the aggregate activity window. It does not recover individual task start times. Discord advances the clock locally. The worker sends no end time or periodic clock updates.

The worker writes only timestamp, activity type, numeric Discord image ID when available, button and URL counts and acknowledgment flags to runtime/last-ack.json. This records the most recent acknowledged card, even after clearing. Refer to health.json for current status. Client rendering and button visibility can vary by viewer.

## License

The original application code, scripts, tests and documentation are licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`).

The optional Null Signal release GIFs and other OpenAI pet artwork are excluded. This license grants no rights to OpenAI or Discord trademarks. Third-party tools and dependencies retain their own terms. See [NOTICE](NOTICE) for the full scope.
