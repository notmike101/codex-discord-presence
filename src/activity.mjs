// SPDX-License-Identifier: GPL-3.0-only

/** @import { Observation, RemoteCounts, Settings, ViewState, Card } from './contracts.mjs' */

import { render } from './discord/card.mjs';
import { fresh, ttl, snapshotTtl } from './observations.mjs';
import { projectsFor } from './privacy/projects.mjs';

/**
 * Discard stale evidence and reconcile competing reports before rendering.
 *
 * @param {Observation[]} events - Timestamped observations from all enabled sources.
 * @param {Settings} cfg - Local worker configuration.
 * @param {number} now - Observation time in Unix milliseconds.
 * @param {RemoteCounts|null} [remote] - Optional anonymous legacy counts.
 * @param {Map<string,string>} verified - Current public repositories indexed by origin fingerprint.
 * @param {ViewState} view - Mutable rotation and elapsed-time state for one worker.
 * @returns {Card|null} Watching payload or null when idle.
 */
function activity(events, cfg, now, remote = null, verified = new Map(), view = {}) {
    /** @type {Map<string,Observation>} */
    const latest = new Map();

    for (const e of events) {
        // Retain stop records until all earlier monitor snapshots have expired.
        const lifetime = e.source === 'snapshot' || !e.active ? snapshotTtl : ttl;

        if (!fresh(e.time, now, lifetime)) {
            continue;
        }

        const prior = latest.get(e.id);

        if (
            !prior
            || e.time > prior.time
            || (e.time === prior.time && (!e.active || (prior.active && prior.source === 'snapshot')))
        ) {
            latest.set(e.id, e);
        }
    }

    const active = [...latest.values()].filter((e) => e.active);
    const summary = projectsFor(active, cfg, verified);
    let sessions = active.length;

    if (
        cfg.remote === true
        && remote
        && fresh(remote.time, now)
        && Number.isSafeInteger(remote.sessions)
        && Number.isSafeInteger(remote.projects)
        && remote.sessions <= 999
        && remote.projects > 0
        && remote.projects <= remote.sessions
    ) {
        summary.privateCount += remote.projects;
        sessions += remote.sessions;
    }

    return render({ ...summary, sessions }, cfg.art ?? {}, now, view);
}

export { activity };
