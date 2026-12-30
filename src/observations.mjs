// SPDX-License-Identifier: GPL-3.0-only

import { createHash } from 'node:crypto';
import path from 'node:path';

const ttl = 180_000;
/**
 * Hash a local identifier before persisting it.
 *
 * @param {string} value - Identifier to pseudonymize.
 * @returns {string} Lowercase SHA-256 digest.
 */
const digest = (value) => createHash('sha256').update(value).digest('hex');
const key = /^[\da-f]{64}$/;
const snapshotTtl = 420_000;
/**
 * Reject future events and evidence at or past its expiry.
 *
 * @param {number} time - Event time in Unix milliseconds.
 * @param {number} now - Observation time in Unix milliseconds.
 * @param {number} lifetime - Maximum evidence age in milliseconds.
 * @returns {boolean} Whether the observation is usable.
 */
const fresh = (time, now, lifetime = ttl) =>
    Number.isSafeInteger(time) && time <= now && time > now - lifetime;

/**
 * Normalize Windows directory spelling before anonymous grouping.
 *
 * @param {unknown} cwd - Reported checkout directory.
 * @returns {string} Directory digest or shared unknown key.
 */
function project(cwd) {
    if (typeof cwd !== 'string' || !cwd) {
        return digest('unknown');
    }

    return digest(
        path.win32
            .normalize(cwd.replace(/^\\\\\?\\/, ''))
            .replace(/\\$/, '')
            .toLowerCase(),
    );
}

export { digest, ttl, snapshotTtl, fresh, project, key };
