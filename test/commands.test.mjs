// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Presence } from '../src/discord/presence.mjs';
import { copyApp, scratch } from './helpers.mjs';

test('root commands resolve configuration and snapshots relative to the installation', (t) => {
    const dir = scratch(t);

    copyApp(dir);
    const options = {
        cwd: path.dirname(dir),
        windowsHide: true,
        env: { ...process.env, CODEX_HOME: dir },
        encoding: 'utf8',
    };
    const feed = path.join(dir, 'feed.mjs');
    const main = path.join(dir, 'main.mjs');
    const input = JSON.stringify({ source: 'fixture', sessions: [{ id: 'sample' }], time: Date.now() });

    assert.equal(spawnSync(process.execPath, [feed, 'snapshot'], { ...options, input }).status, 0);
    const result = spawnSync(process.execPath, [main, '--check'], options);

    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout), {
        configured: false,
        history: 'unavailable / no server',
        activity: '1 active session',
    });
    const key = spawnSync(process.execPath, [main, '--project-key', dir], options);

    assert.match(key.stdout.trim(), /^[\da-f]{64}$/);
    const bad = spawnSync(process.execPath, [feed, 'snapshot'], { ...options, input: 'invalid' });

    assert.equal(bad.status, 1);
    assert.equal(bad.stderr.trim(), 'Presence snapshot rejected');
});

test('fallback retries a static key and avoids resending a failed URL', async (t) => {
    const dir = scratch(t);
    const client = new Presence('10000000000000000', dir);
    const calls = [];

    client.rpc.update = t.mock.fn((card) => {
        calls.push(card.assets.large_image);

        return { hasImage: true, proxy: false };
    });
    const card = { type: 3, details: 'Example', assets: { large_image: 'https://example.org/pose.gif' } };
    const art = { fallback: 'still' };

    assert.equal(await client.update(card, art), 'watching-static');
    assert.equal(await client.update(card, art), 'watching-static');
    assert.deepEqual(calls, [card.assets.large_image, 'still', 'still']);
    assert.doesNotMatch(fs.readFileSync(path.join(dir, 'last-ack.json'), 'utf8'), /example|pose/i);
});
