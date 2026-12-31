// SPDX-License-Identifier: GPL-3.0-only

/** @import { Card, Repository, CatalogueResponse } from '../src/contracts.mjs' */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { activity } from '../src/activity.mjs';
import { snapshotTtl } from '../src/observations.mjs';
import { scratch, event } from './helpers.mjs';

const now = Date.now();

test('public remote label binds verified source, session and group only', async (t) => {
    const { remoteKey } = await import('../src/privacy/projects.mjs');
    const { publish, feeds } = await import('../src/sources/feed.mjs');
    const dir = scratch(t);

    const untrusted = { id: 'one', group: 'public', label: 'sensitive' };

    publish(dir, { source: 'trusted', time: now, sessions: [untrusted] }, now);
    const [entry] = feeds(dir, now);
    const allowed = { repository: 'owner/example', label: 'Example' };
    const cfg = { verifiedRemote: { [remoteKey(entry)]: allowed } };
    const { fingerprint } = await import('../src/privacy/github.mjs');
    const verified = new Map([[fingerprint('owner/example'), 'owner/example']]);

    assert.equal(activity([entry], cfg, now)?.details, 'Private projects (1)');
    assert.deepEqual(activity([entry], cfg, now, null, verified)?.buttons, [
        { label: 'Example', url: 'https://github.com/owner/example' },
    ]);

    for (const field of ['origin', 'id', 'project']) {
        assert.equal(
            activity([{ ...entry, [field]: 'a'.repeat(64) }], cfg, now, null, verified)?.details,
            'Private projects (1)',
        );
    }

    assert.equal(
        activity([entry, { ...entry, id: 'a'.repeat(64) }], cfg, now, null, verified)?.details,
        'Private projects (1)',
    );
    allowed.label = 'anything else';
    assert.equal(activity([entry], cfg, now, null, verified)?.details, 'Private projects (1)');
});

test('only owner public repos are linked, at most two buttons', async () => {
    const { catalogue, fingerprint } = await import('../src/privacy/github.mjs');
    const verified = await catalogue('owner', (url) => {
        assert.equal(url, 'https://api.github.com/users/owner/repos?type=owner&per_page=100&page=1');

        return {
            ok: true,
            headers: new Map(),
            /**
             * Simulate a catalogue containing invalid and private results.
             *
             * @returns {Repository[]} Synthetic repository metadata.
             */
            json: () =>
                [
                    'owner/one',
                    'owner/two',
                    'owner/three',
                    'outsider/other',
                    'owner/work',
                    'owner/oops?url',
                ].map((full_name) => ({
                    full_name,
                    private: full_name.endsWith('/work'),
                    visibility: 'public',
                })),
        };
    });

    assert.equal(verified.size, 3);
    const card = activity(
        ['one', 'two', 'three', 'work'].map((n) => ({ ...event(n, n), repo: fingerprint(`owner/${n}`) })),
        {},
        now,
        null,
        verified,
    );

    assert.ok(card?.buttons);
    assert.equal(card.details, 'Private projects (1) | one | three | two');
    assert.deepEqual(
        card.buttons.map((b) => b.url),
        ['https://github.com/owner/one', 'https://github.com/owner/three'],
    );
});

test('trusted Git metadata requires a current public match and stores no origin', async (t) => {
    const { publish, feeds } = await import('../src/sources/feed.mjs');
    const { fingerprint } = await import('../src/privacy/github.mjs');
    const dir = scratch(t);
    const verified = new Map([[fingerprint('owner/example'), 'owner/example']]);
    /**
     * Exercise a single producer with an untrusted origin.
     *
     * @param {string} source - Producer identifier.
     * @param {string} originUrl - Synthetic Git remote URL.
     * @returns {Card} Rendered sample.
     */
    const sample = (source, originUrl) => {
        const untrusted = { id: 'x', label: 'ignored', gitInfo: { originUrl } };

        publish(
            dir,
            {
                source: 'monitor',
                sessions: [untrusted],
                time: now,
            },
            now,
        );
        const rows = feeds(dir, now);

        assert.doesNotMatch(
            fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8'),
            /owner|example|github|ignored/i,
        );

        const result = activity(rows, { gitSource: source }, now, null, verified);

        assert.ok(result);

        return result;
    };

    assert.equal(sample('other', 'https://github.com/owner/example').buttons, undefined);

    for (const url of [
        'owner/example',
        'https://github.com/owner/private',
        'https://user@github.com/owner/example',
        'https://github.com/owner/example?x',
        'https://github.com.other/owner/example',
    ]) {
        assert.equal(sample('monitor', url).buttons, undefined);
    }

    assert.equal(
        sample('monitor', 'git@github.com:owner/example.git')?.buttons?.[0].url,
        'https://github.com/owner/example',
    );
});

test('visibility loss and offline refresh remove links without losing session evidence', async (t) => {
    const { catalogue, gitOrigin } = await import('../src/privacy/github.mjs');
    const { publish, feeds } = await import('../src/sources/feed.mjs');
    const dir = scratch(t);
    const cfg = { gitSource: 'monitor' };
    const originFingerprint = gitOrigin('https://github.com/Sample/Widget.git');

    publish(
        dir,
        { source: 'monitor', sessions: [{ id: 'one', gitInfo: { originFingerprint } }], time: now },
        now,
    );
    let at = now;
    let mode = 'public';
    /**
     * Simulate a metadata refresh or network outage.
     *
     * @returns {CatalogueResponse} Mock response.
     */
    const request = () => {
        if (mode === 'offline') {
            throw new Error('offline');
        }

        return {
            ok: true,
            headers: new Map(),
            /**
             * Expose the current visibility fixture.
             *
             * @returns {Repository[]} Repository records.
             */
            json: () => [{ full_name: 'sample/widget', visibility: mode, private: mode === 'private' }],
        };
    };

    /**
     * Sample the worker with a controlled catalogue clock.
     *
     * @returns {Promise<Card|null>} Rendered activity.
     */
    const sample = async () =>
        activity(feeds(dir, at), cfg, at, null, await catalogue('sample', request, () => at));

    assert.equal((await sample())?.buttons?.[0].url, 'https://github.com/sample/widget');

    /**
     * Verify the next cache refresh preserves session evidence.
     *
     * @param {string} next - Simulated visibility or outage.
     * @returns {Promise<void>} Completion of transition assertions.
     */
    async function transition(next) {
        at += 90_001;
        mode = next;
        const card = await sample();

        if (next === 'public') {
            assert.equal(card?.details, 'widget');
        } else {
            assert.deepEqual(card, {
                type: 3,
                status_display_type: 1,
                timestamps: { start: Math.floor(at / 1_000) },
                details: 'Private projects (1)',
                state: 'Codex · 1 active session · 1 project',
            });
        }
    }

    await transition('private');
    await transition('public');
    await transition('offline');
    at = now + snapshotTtl;
    assert.equal(await sample(), null);
});

test('extended Windows drive checkout is resolved without allowing UNC or device paths', { skip: process.platform !== 'win32' }, async (t) => {
    const { originKey, fingerprint } = await import('../src/privacy/github.mjs');
    const dir = scratch(t);
    const git = path.join(dir, '.git');

    fs.mkdirSync(git);
    fs.writeFileSync(path.join(git, 'config'), '[remote "origin"]\n    url = https://github.com/owner/example.git\n');

    const expected = fingerprint('owner/example');

    assert.equal(originKey(dir), expected);
    assert.equal(originKey(`\\\\?\\${dir}`), expected);
    assert.equal(originKey('\\\\?\\UNC\\server\\share'), undefined);
    assert.equal(originKey(`\\\\.\\${dir}`), undefined);
});
