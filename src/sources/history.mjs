// SPDX-License-Identifier: GPL-3.0-only

/** @import { Observation } from '../contracts.mjs' */

import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { digest, project, fresh } from '../observations.mjs';
import { originKey } from '../privacy/github.mjs';

/**
 * Read recent open turns without reading turn content.
 *
 * @param {string} home - Codex data directory.
 * @param {number} now - Observation time in Unix milliseconds.
 * @returns {Observation[]} Fresh observations for unarchived sessions.
 */
function local(home, now) {
    /** @type {DatabaseSync[]} */
    const databases = [];

    /**
     * Track each read-only database handle for cleanup.
     *
     * @param {string} file - File path.
     * @returns {DatabaseSync} Opened SQLite connection.
     */
    function open(file) {
        const db = new DatabaseSync(path.join(home, file), { readOnly: true, timeout: 150 });

        databases.push(db);

        return db;
    }

    try {
        const history = open('thread_history_1.sqlite');
        const state = open('state_5.sqlite');
        const lookup = state.prepare('SELECT cwd FROM threads WHERE id=? AND archived=0');
        // Old interrupted runs can stay inProgress indefinitely. Only consider the latest turn.
        const rows = history
            .prepare(
                'SELECT t.thread_id AS id, t.started_at*1000 AS start, '
                + '(SELECT max(max(coalesce(i.created_at_ms,0),coalesce(i.completed_at_ms,0),coalesce(i.started_at_ms,0))) '
                + 'FROM thread_items i WHERE i.thread_id=t.thread_id AND i.turn_id=t.turn_id) AS last '
                + 'FROM thread_turns t WHERE t.status=\'inProgress\' AND t.completed_at IS NULL '
                + 'AND NOT EXISTS (SELECT 1 FROM thread_turns n WHERE n.thread_id=t.thread_id AND n.rollout_ordinal>t.rollout_ordinal)',
            )
            .all();
        const events = [];

        for (const row of rows) {
            if (typeof row.id !== 'string' || typeof row.start !== 'number') {
                continue;
            }

            const time = Math.max(row.start, typeof row.last === 'number' ? row.last : 0);

            if (!fresh(time, now)) {
                continue;
            }

            const thread = lookup.get(row.id);

            if (thread) {
                events.push({
                    id: digest(row.id),
                    project: project(thread.cwd),
                    repo: originKey(thread.cwd),
                    time,
                    active: true,
                });
            }
        }

        return events;
    } finally {
        for (const db of databases) {
            db.close();
        }
    }
}

export { local };
