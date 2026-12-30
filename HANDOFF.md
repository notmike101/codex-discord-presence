# Operational handoff

## Installed on Windows

- Windows Node 26.10.0 and PowerShell 7.7.0. No dependency installation.
- The dedicated Codex app ID is configured locally. No custom art, no public labels, remote disabled. Configuration, runtime data and generated hooks.local.json are excluded from Git.
- Per-user Startup shortcut installed. The hidden worker is running. Hooks are prepared but not installed or trusted. No artwork was uploaded.
- The worker reads existing local evidence automatically. An approved public image URL or app asset key is required for custom artwork.
- No documented live desktop pet animation state feed was identified. Local settings showed selection and artwork cache metadata. Neither established the currently displayed frame. Do not export cached private or signed URLs.

## Tests on Windows

- Four tests passed using node --test test.mjs. Coverage includes multiple sessions, directory allowlisting, private grouping, truncation, stale/future timestamps, remote count validation, SQLite fixtures, hook suppression and deduplication, protocol framing, ping, Watching-only enforcement, CLI startup and clearing through a mock pipe.
- node main.mjs --check read the actual history schema and reported idle. Older inProgress entries were excluded. The current delegated cloud session did not register in that data. No real concurrent multi-host run was validated.
- The real hidden WScript launcher in an isolated copy reported needs-configuration, then exited and released its PID file when disabled. A fresh Windows sign-in remains untested.
- Separate short live test using the public [Orbit test configuration](https://github.com/laurojillian/orbit-presence/blob/main/src/project.json) and its existing animated GIF returned type 3 and a Discord media-proxy image reference. Discord acknowledged clearing the test. The app ID and artwork are excluded from runtime configuration and source. No on-screen playback check was made during the game. Media acceptance cannot prove visible animation.
- When a live local turn is available, validate a real Codex turn and its completion. Check the privacy of the rendered text and artwork in a viewing client, then verify reconnection after Discord restarts. Test trusted hooks separately if desktop history is incomplete.

## Follow-up checks

Six tests now pass including IPC reconnection and a simulated two-active/one-idle read-only app-server response. The installed CLI reported a refused control socket. The live check still reported local history available, no reachable server, and idle. The local custom pets folder was empty. No real multi-host or Doot signal was confirmed.

## Dedicated application checks

The portal confirmed creation of Codex. Verified the Startup shortcut target and arguments, worker process with no window, and idle health. A manually emitted hook event for the real current delegated session produced Private projects (1) and 1 active session. The installed worker reported watching and returned to idle after Stop. A separate, temporary neutral alias test received type 3 acknowledgments before and after disconnecting and reconnecting the RPC client, followed by a clear acknowledgment. No public alias was persisted. These checks do not establish automatic cloud event delivery or visible rendering in another client. The game and Discord client were left running.
