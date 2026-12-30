// SPDX-License-Identifier: GPL-3.0-only

/** @import { Observation } from '../src/contracts.mjs' */

import fs from 'node:fs';
import path from 'node:path';
import { project } from '../src/observations.mjs';

const now = Date.now();
const root = path.join(import.meta.dirname, '..', 'runtime');

/**
 * Create an isolated directory removed after the test.
 *
 * @param {import('node:test').TestContext} t - Node test context for cleanup.
 * @returns {string} Temporary fixture directory.
 */
function scratch(t) {
    fs.mkdirSync(root, { recursive: true });
    const dir = fs.mkdtempSync(path.join(root, 'test-'));

    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    return dir;
}

/**
 * Build an anonymous local session fixture.
 *
 * @param {string} id - Session identifier.
 * @param {string} dir - Local data directory.
 * @returns {Observation} Active observation.
 */
const event = (id, dir) => ({ id, project: project(dir), time: now, active: true });

/**
 * Copy only the runnable application and stable command wrappers.
 *
 * @param {string} dir - Local data directory.
 */
function copyApp(dir) {
    const base = path.resolve(import.meta.dirname, '..');

    for (const f of ['main.mjs', 'hook.mjs', 'feed.mjs', 'src']) {
        fs.cpSync(path.join(base, f), path.join(dir, f), { recursive: true });
    }
}

export { scratch, copyApp, event };
