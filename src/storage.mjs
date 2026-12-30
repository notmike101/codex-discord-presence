// SPDX-License-Identifier: GPL-3.0-only

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Read an optional JSON file with Windows BOM support.
 *
 * @param {string} location - Local JSON file path.
 * @returns {unknown} Parsed value or null on failure.
 */
function json(location) {
    try {
        return JSON.parse(fs.readFileSync(location, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
        return null;
    }
}

/**
 * Atomically replace local state using a sibling temporary file.
 *
 * @param {string} file - File path.
 * @param {unknown} data - Serializable local state.
 */
function save(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomUUID()}`;

    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
}

export { json, save };
