// SPDX-License-Identifier: GPL-3.0-only

/** @import { Observation, Snapshot, StoredSession } from '../contracts.mjs' */

import fs from 'node:fs';
import path from 'node:path';
import { digest, snapshotTtl, project as directoryKey } from '../observations.mjs';
import { gitOrigin } from '../privacy/github.mjs';
import { json, save } from '../storage.mjs';
import { record } from '../validation.mjs';

/**
 * Check the restricted alphabet for producer and group identifiers.
 *
 * @param {unknown} value - Untrusted candidate value.
 * @returns {value is string} Whether the identifier is safe to hash.
 */
const valid = (value) => typeof value === 'string' && /^[\w.-]{1,128}$/.test(value);
/**
 * Validate a stored SHA-256 digest.
 *
 * @param {unknown} value - Untrusted candidate value.
 * @returns {value is string} Whether the digest has the expected format.
 */
const hash = (value) => typeof value === 'string' && /^[\da-f]{64}$/.test(value);

/* A source owns one complete snapshot. Replacing it drops omitted sessions.
   Stable IDs deduplicate across sources and with native hooks. No feed label is public. */
/**
 * Replace one producer snapshot atomically after validating all observations.
 *
 * @param {string} dir - Local data directory.
 * @param {Snapshot} snapshot - Input record.
 * @param {number} now - Observation time in Unix milliseconds.
 * @param {string} [localDirectory] - Optional working directory for local events.
 */
function publish(dir, { source, sessions, time }, now = Date.now(), localDirectory = undefined) {
    if (
        !valid(source)
        || !Array.isArray(sessions)
        || sessions.length > 100
        || !Number.isSafeInteger(time)
        || time > now
        || time <= now - snapshotTtl
    ) {
        throw new Error('Invalid snapshot');
    }

    const file = path.join(dir, `${digest(source)}.json`);
    /** @type {Map<string,StoredSession>} */
    const rows = new Map();

    for (const item of sessions) {
        if (!valid(item?.id) || (item.group !== undefined && !valid(item.group))) {
            throw new Error('Invalid entry');
        }

        const id = digest(item.id);
        const url = item.gitInfo?.originUrl;
        // An unsupported origin must suppress a stale manual mapping.
        const key = item.gitInfo?.originFingerprint;
        /** @type {StoredSession['git']} */
        let git;

        if (key !== null && key !== undefined) {
            git = hash(key) && (url === null || url === undefined) ? key : false;
        } else if (url !== null && url !== undefined) {
            git = gitOrigin(url) ?? false;
        }

        const project = localDirectory
            ? directoryKey(localDirectory)
            : digest(`anonymous-feed:${item.group ?? (git || 'unknown')}`);

        rows.set(id, { id, git, project });
    }

    const prior = json(file);

    if (record(prior) && typeof prior.time === 'number' && prior.time > time) {
        throw new Error('Old snapshot');
    }

    save(file, { time, sessions: [...rows.values()] });
}

/**
 * Read fresh hashed observations without retaining source labels.
 *
 * @param {string} dir - Local data directory.
 * @param {number} now - Observation time in Unix milliseconds.
 * @returns {Observation[]} Active snapshot entries.
 */
function feeds(dir, now) {
    /** @type {Observation[]} */
    const events = [];

    if (!fs.existsSync(dir)) {
        return events;
    }

    for (const name of fs.readdirSync(dir)) {
        if (!/^[\da-f]{64}\.json$/.test(name)) {
            continue;
        }

        const file = path.join(dir, name);

        try {
            if (fs.statSync(file).size > 32_768) {
                continue;
            }

            const raw = json(file);

            if (!record(raw) || typeof raw.time !== 'number') {
                continue;
            }

            const { time, sessions } = raw;

            if (
                !Number.isSafeInteger(time)
                || time > now
                || !Array.isArray(sessions)
                || sessions.length > 100
            ) {
                continue;
            }

            if (time <= now - snapshotTtl) {
                if (time < now - 86_400_000) {
                    fs.unlinkSync(file);
                }

                continue;
            }

            for (const row of sessions) {
                if (record(row) && hash(row.id) && hash(row.project)) {
                    const git = row.git === undefined || hash(row.git) ? row.git : false;

                    events.push({
                        id: row.id,
                        git,
                        project: row.project,
                        origin: name.slice(0, -5),
                        privateOnly: true,
                        source: 'snapshot',
                        time,
                        active: true,
                    });
                }
            }
        } catch {
            /* Ignore an unavailable input and continue. */
        }
    }

    return events;
}

export { valid, publish, feeds };
