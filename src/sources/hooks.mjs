// SPDX-License-Identifier: GPL-3.0-only

import fs from 'node:fs';
import path from 'node:path';
import { digest, project, key, fresh, ttl, snapshotTtl } from '../observations.mjs';
import { originKey } from '../privacy/github.mjs';
import { save } from '../storage.mjs';

/**
 * Persist only hashed identity, activity state and event time.
 *
 * @param {string} dir - Local data directory.
 * @param {object} input - Parsed ephemeral hook input.
 * @param {number} now - Observation time in Unix milliseconds.
 */
function hook(dir, input, now) {
    const { session_id: id, cwd, hook_event_name: name, agent_id: agent } = input;

    if (typeof id !== 'string' || !id || agent) {
        return;
    }

    if (!['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'SessionEnd'].includes(name)) {
        return;
    }

    save(path.join(dir, `${digest(id)}.json`), {
        project: project(cwd),
        repo: originKey(cwd),
        time: now,
        active: !['Stop', 'SessionEnd'].includes(name),
    });
}

/**
 * Retain Stop markers long enough to invalidate earlier remote observations.
 *
 * @param {string} dir - Local data directory.
 * @param {number} now - Observation time in Unix milliseconds.
 * @returns {object[]} Recent active and terminal events.
 */
function hooks(dir, now) {
    const events = [];

    if (!fs.existsSync(dir)) {
        return events;
    }

    for (const file of fs.readdirSync(dir)) {
        if (!/^[\da-f]{64}\.json$/.test(file)) {
            continue;
        }

        const location = path.join(dir, file);

        try {
            const { project, time, active, repo } = JSON.parse(fs.readFileSync(location, 'utf8'));

            if (time < now - 86_400_000) {
                fs.unlinkSync(location);
            } else if (
                fresh(time, now, active ? ttl : snapshotTtl)
                && typeof active === 'boolean'
                && key.test(project)
            ) {
                events.push({ id: file.slice(0, -5), project, time, active, repo });
            }
        } catch {
            /* Ignore an unavailable input and continue. */
        }
    }

    return events;
}

export { hook, hooks };
