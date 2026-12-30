# Windows verification and operations

Run `node --test test.mjs` before installation. The automated tests use temporary data and isolated IPC. They cover privacy, grouping, allowlists, public links, activity expiry, source deduplication, SQLite history, app-server responses, reconnects, image acknowledgments and clearing.

## Deployment checks

1. Run `node main.mjs --check`. This reports aggregate activity without sending a card.
2. Use `./setup.ps1 install` and verify the per-user Startup shortcut. Check runtime/health.json for the latest status transition. An unavailable app server leaves local history, trusted hooks and configured feeds available.
3. Observe a real session, then a second concurrent session. Check that unknown projects remain grouped and only verified public repositories have buttons.
4. Compare runtime/last-ack.json with your application asset list. Discord returns type 3 for Watching. For a static image the numeric image ID should match the selected pose. For external art check the media proxy flag. Confirm visible playback separately in a viewing client.
5. Check that Stop and an empty monitor snapshot remove their respective activities. Idle should clear the card. Check recovery after restarting Discord and after a fresh sign-in.

## Validation scope

A Windows integration run confirmed a hidden startup launch, two monitored sessions, anonymous grouping, a public button and URL metadata. The static Null Signal example in the README was verified against Discord asset IDs for both the running pose and a temporary laptop fallback, then restored to normal workload selection. A subsequent live test confirmed two public buttons and two URLs on the same Watching card. Anonymous release downloads matched the local GIFs. Both media proxy responses decoded to 448 by 448 animated GIFs with six frames over 1.2 seconds and eight frames over 0.8 seconds respectively. The profile owner confirmed visible animation. A desktop RPC probe returned the exact public details URL and normalized start timestamp. Three- and five-repository rotation checks used synthetic data. Live renderer synchronization, fresh sign-in and concurrent native sessions on separate hosts remain unverified.

Keep machine-specific notes under the ignored runtime directory. Never include production configuration, real event payloads, session IDs or downloaded artwork in a commit.
