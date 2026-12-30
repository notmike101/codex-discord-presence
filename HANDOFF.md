# Operational handoff

## Ready locally

- Windows Node 26.10.0 and PowerShell 7.7.0. No dependency installation.
- Local configuration template copied with blank ID, no artwork, no public labels and remote disabled. Generated hooks.local.json only. Both files are ignored.
- No Startup entry installed, no hooks activated, no production worker running. No Discord developer application or pet artwork was created or published.
- The minimum remaining input for unattended operation is an authorized Discord Application ID. Then configure and install per README. An approved public image URL or app asset key is separately required for custom artwork.
- No documented live desktop pet animation state feed was identified. Local settings showed selection and artwork cache metadata. Neither established the currently displayed frame. Do not export cached private or signed URLs.

## Tests on Windows

- Four tests passed using node --test test.mjs. Coverage includes multiple sessions, directory allowlisting, private grouping, truncation, stale/future timestamps, remote count validation, SQLite fixtures, hook suppression and deduplication, protocol framing, ping, Watching-only enforcement, CLI startup and clearing through a mock pipe.
- node main.mjs --check read the actual history schema and reported idle. Older inProgress entries were excluded. The current delegated cloud session did not register in that data. No real concurrent multi-host run was validated.
- The real hidden WScript launcher in an isolated copy reported needs-configuration, then exited and released its PID file when disabled. Windows logon and production registration remain untested.
- Separate short live test using the public [Orbit test configuration](https://github.com/laurojillian/orbit-presence/blob/main/src/project.json) and its existing animated GIF returned type 3 and a Discord media-proxy image reference. Discord acknowledged clearing the test. The app ID and artwork are excluded from runtime configuration and source. No on-screen playback check was made during the game. Media acceptance cannot prove visible animation.
- Once configured, validate a real Codex turn and its completion. Check the privacy of the rendered text and artwork in a viewing client, then verify reconnection after Discord restarts. Test trusted hooks separately if desktop history is incomplete.

## Follow-up checks

Six tests now pass including IPC reconnection and a simulated two-active/one-idle read-only app-server response. The installed CLI reported a refused control socket. The live check still reported local history available, no reachable server, and idle. The local custom pets folder was empty. No real multi-host or Doot signal was confirmed. An authorized dedicated ID is still required before starting the production worker.
