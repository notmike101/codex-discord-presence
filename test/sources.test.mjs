// SPDX-License-Identifier: GPL-3.0-only

/** @import { Card, ServerParams } from '../src/contracts.mjs' */

/** @typedef {{data: string[]} | {thread: {id: string, cwd: string, preview: string, status: {type: 'active'|'idle'}}}} ThreadFixture */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { activity } from '../src/activity.mjs';
import { ttl, snapshotTtl } from '../src/observations.mjs';
import { local } from '../src/sources/history.mjs';
import { hook, hooks } from '../src/sources/hooks.mjs';
import { scratch, copyApp } from './helpers.mjs';

const now = Date.now();

test('SQLite active, stale, archived and completed turns plus hook deduplication', (t) => {
    const dir = scratch(t);
    let db = new DatabaseSync(path.join(dir, 'state_5.sqlite'));

    db.exec(
        'CREATE TABLE threads(id,cwd,archived); INSERT INTO threads VALUES (\'a\',\'secret\',0),(\'b\',\'other\',0),(\'c\',\'hidden\',1)',
    );
    db.close();
    db = new DatabaseSync(path.join(dir, 'thread_history_1.sqlite'));
    db.exec(
        'CREATE TABLE thread_turns(thread_id,turn_id,started_at,status,completed_at,rollout_ordinal); CREATE TABLE thread_items(thread_id,turn_id,created_at_ms,completed_at_ms,started_at_ms); INSERT INTO thread_turns VALUES (\'a\',1,0,\'inProgress\',NULL,1),(\'b\',2,0,\'inProgress\',NULL,2),(\'c\',3,0,\'inProgress\',NULL,3)',
    );

    for (const [id, n] of [
        ['a', 1],
        ['c', 3],
    ]) {
        db.prepare('INSERT INTO thread_items VALUES(?,?,?,NULL,NULL)').run(id, n, now);
    }

    const rows = local(dir, now);

    assert.equal(rows.length, 1);
    assert.deepEqual(local(dir, now + ttl), []);
    const payload = { session_id: 'a', cwd: 'secret', hook_event_name: 'PostToolUse', prompt: 'sensitive' };

    hook(dir, payload, now);
    assert.equal(
        activity([...rows, ...hooks(dir, now)], {}, now)?.state,
        'Codex · 1 active session · 1 project',
    );
    hook(dir, { session_id: 'a', cwd: 'secret', hook_event_name: 'Stop' }, now);
    assert.equal(activity([...rows, ...hooks(dir, now)], {}, now), null);
    db.exec('INSERT INTO thread_turns VALUES(\'a\',4,0,\'completed\',1,4)');
    db.close();
    assert.deepEqual(local(dir, now), []);
});

test('read-only app-server adapter limits returned fields and observes parallel turns', async () => {
    const { Observer } = await import('../src/sources/server.mjs');
    const obs = new Observer('');

    /**
     * Simulate an available proxy.
     *
     * @returns {Promise<boolean>} Connection status.
     */
    obs.connect = () => Promise.resolve(true);
    /**
     * Serve metadata only and reject other app-server methods.
     *
     * @param {string} method - App-server method.
     * @param {ServerParams} params - Read-only request parameters.
     * @returns {Promise<ThreadFixture>} Synthetic protocol response.
     */
    obs.call = (method, params) => {
        if (method === 'thread/loaded/list') {
            return Promise.resolve({ data: ['first', 'second', 'third'] });
        }

        assert.equal(method, 'thread/read');
        assert.ok('threadId' in params);
        assert.equal(params.includeTurns, false);

        return Promise.resolve({
            thread: {
                id: params.threadId,
                cwd: 'confidential',
                preview: 'hidden',
                status: { type: params.threadId === 'third' ? 'idle' : 'active' },
            },
        });
    };

    const rows = await obs.snapshot();

    assert.ok(rows);

    assert.doesNotMatch(JSON.stringify(rows), /first|second|third|confidential|hidden/);
    const sampled = Date.now();

    assert.deepEqual(activity(rows, {}, sampled), {
        type: 3,
        status_display_type: 1,
        timestamps: { start: Math.floor(sampled / 1_000) },
        state: 'Codex · 2 active sessions · 1 project',
        details: 'Private projects (1)',
    });
});

test('per-source snapshots deduplicate, expire independently and force private grouping', async (t) => {
    const { publish, feeds } = await import('../src/sources/feed.mjs');
    const dir = scratch(t);
    const one = {
        source: 'west',
        time: now,
        sessions: [
            { id: 'unit1', group: 'classified' },
            { id: 'unit1', group: 'classified' },
        ],
    };
    const two = {
        source: 'east',
        time: now + 1,
        sessions: [
            { id: 'unit1', group: 'classified' },
            { id: 'unit2', group: 'classified' },
        ],
    };

    publish(dir, one, now);
    publish(dir, two, now + 1);
    const rows = feeds(dir, now + 1);

    assert.equal(rows.length, 3);
    const cfg = { publicProjects: { [rows[0].project]: 'forbidden' } };

    assert.deepEqual(activity(rows, cfg, now + 1), {
        type: 3,
        status_display_type: 1,
        timestamps: { start: Math.floor((now + 1) / 1_000) },
        state: 'Codex · 2 active sessions · 1 project',
        details: 'Private projects (1)',
    });
    assert.equal(feeds(dir, now + snapshotTtl).length, 2);
    assert.equal(activity(feeds(dir, now + snapshotTtl + 1), cfg, now + snapshotTtl + 1), null);

    for (const file of fs.readdirSync(dir)) {
        assert.doesNotMatch(
            file + fs.readFileSync(path.join(dir, file), 'utf8'),
            /classified|west|east|unit1|unit2/,
        );
    }

    publish(dir, { ...two, time: now + 2, sessions: [] }, now + 2);
    assert.equal(activity(feeds(dir, now + 2), cfg, now + 2)?.state, 'Codex · 1 active session · 1 project');
    assert.throws(() => publish(dir, two, now + 3));
    assert.throws(() => publish(dir, one, now - 1));
    assert.throws(() => publish(dir, { ...one, source: '../outside' }, now));
    assert.throws(() => publish(dir, { ...one, sessions: [{ id: 'secret text' }] }, now));
    publish(dir, { ...one, time: now + 3, sessions: [] }, now + 3);
    assert.equal(activity(feeds(dir, now + 3), cfg, now + 3), null);
});

test('feed CLI takes current thread from environment without exposing it', async (t) => {
    const dir = scratch(t);

    copyApp(dir);
    /**
     * Execute the real snapshot command in an isolated directory.
     *
     * @param {string} mode - Feed CLI operation.
     * @param {string} id - Session identifier.
     * @returns {import('node:child_process').SpawnSyncReturns<Buffer>} Child process result.
     */
    const run = (mode, id) =>
        spawnSync(process.execPath, ['feed.mjs', mode], {
            cwd: dir,
            windowsHide: true,
            env: { ...process.env, CODEX_THREAD_ID: id },
        });
    const { feeds } = await import('../src/sources/feed.mjs');
    /**
     * Combine native and snapshot test evidence.
     *
     * @returns {Card|null} Current test card.
     */
    const sample = () =>
        activity(
            [
                ...feeds(path.join(dir, 'runtime', 'feeds'), Date.now()),
                ...hooks(path.join(dir, 'events'), Date.now()),
            ],
            {},
            Date.now(),
        );

    for (const id of ['one', 'two', 'one']) {
        assert.equal(run('active', id).status, 0);
    }

    assert.equal(sample()?.state, 'Codex · 2 active sessions · 1 project');
    hook(
        path.join(dir, 'events'),
        { session_id: 'one', hook_event_name: 'PostToolUse', cwd: dir },
        Date.now(),
    );
    assert.equal(sample()?.state, 'Codex · 2 active sessions · 1 project');
    hook(path.join(dir, 'events'), { session_id: 'one', hook_event_name: 'Stop' }, Date.now());
    assert.equal(sample()?.state, 'Codex · 1 active session · 1 project');
    assert.equal(run('stop', 'two').status, 0);
    assert.equal(sample(), null);
    assert.equal(run('active', '').status, 1);
});

test('five-minute monitor tolerates jitter while native activity stays short and Stop wins', async (t) => {
    const { publish, feeds } = await import('../src/sources/feed.mjs');
    const dir = scratch(t);
    const native = path.join(dir, 'native');
    const data = { source: 'monitor', time: now, sessions: [{ id: 'same' }] };
    /**
     * Evaluate expiry without waiting for wall time.
     *
     * @param {number} time - Event time in Unix milliseconds.
     * @returns {Card|null} Aggregate at the simulated time.
     */
    const card = (time) => activity([...hooks(native, time), ...feeds(dir, time)], {}, time);
    /**
     * Write a simulated native hook observation.
     *
     * @param {string} name - Hook event name.
     * @param {number} time - Event time in Unix milliseconds.
     */
    const signal = (name, time) => {
        hook(native, { session_id: 'same', cwd: 'example', hook_event_name: name }, time);
    };

    signal('PreToolUse', now);
    assert.equal(card(now + 180_000), null);
    publish(dir, data, now);
    assert.equal(card(now + 390_000)?.state, 'Codex · 1 active session · 1 project');
    assert.equal(card(now + 420_000), null);
    assert.throws(() => publish(dir, data, now + 420_000));
    signal('Stop', now);
    assert.equal(card(now), null);
    assert.equal(card(now + 390_000), null);
    signal('PostToolUse', now + 1);
    assert.equal(card(now + 1)?.state, 'Codex · 1 active session · 1 project');
    signal('SessionEnd', now + 2);
    assert.equal(card(now + 390_000), null);
    publish(dir, { ...data, time: now + 391_000 }, now + 391_000);
    assert.equal(card(now + 391_000)?.state, 'Codex · 1 active session · 1 project');
    publish(dir, { ...data, time: now + 392_000, sessions: [] }, now + 392_000);
    assert.equal(card(now + 392_000), null);
    assert.deepEqual(feeds(dir, now + 392_000 + 86_400_001), []);
    assert.equal(fs.readdirSync(dir).filter((n) => n.endsWith('.json')).length, 0);
});
