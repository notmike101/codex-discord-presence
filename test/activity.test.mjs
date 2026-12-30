// SPDX-License-Identifier: GPL-3.0-only

/** @import { Card } from '../src/contracts.mjs' */

import assert from 'node:assert/strict';

import test from 'node:test';
import { activity } from '../src/activity.mjs';
import { Rpc } from '../src/discord/rpc.mjs';
import { project, ttl } from '../src/observations.mjs';
import { event } from './helpers.mjs';

const now = Date.now();

test('anonymous grouping, retired path labels, aggregate art and no dynamic fields', () => {
    const cfg = {
        publicProjects: { [project('D:\\Sample')]: 'Example' },
        art: { parallel: 'https://example.org/pet.gif' },
    };
    const card = activity(
        [
            event('a', 'D:\\sample'),
            event('b', 'private'),
            event('c', 'private'),
            event('d', 'D:\\sample\\private'),
        ],
        cfg,
        now,
    );

    assert.deepEqual(card, {
        type: 3,
        status_display_type: 1,
        timestamps: { start: Math.floor(now / 1_000) },
        details: 'Private projects (3)',
        state: 'Codex · 4 active sessions · 3 projects',
        assets: { large_image: cfg.art.parallel, large_text: '3 private projects' },
    });
    assert.equal(
        activity([event('b', 'private')], { art: { working: 'file:///secret' } }, now)?.assets,
        undefined,
    );
    assert.throws(() => new Rpc(''));
    const events = Array.from({ length: 100 }, (_, i) => event(String(i), `p${i}`));
    const verified = new Map(events.map((e) => [e.project, `owner/project-${e.id}`]));

    for (const e of events) {
        e.repo = e.project;
    }

    const many = activity(events, cfg, now, null, verified);

    assert.ok(many && many.details.length <= 128 && many.details.includes('more'));
});

test('remote opt-in, counts only, timeout and clock skew', () => {
    const feed = { sessions: 3, projects: 2, time: now, name: 'secret' };

    assert.equal(activity([], {}, now, feed), null);
    assert.deepEqual(activity([], { remote: true }, now, feed), {
        type: 3,
        status_display_type: 1,
        timestamps: { start: Math.floor(now / 1_000) },
        state: 'Codex · 3 active sessions · 2 projects',
        details: 'Private projects (2)',
    });

    for (const time of [now - ttl, now + 1]) {
        assert.equal(activity([], { remote: true }, now, { ...feed, time }), null);
    }
});

test('static recovery preserves activity and does not retry an external fallback', async () => {
    const { fallbackCard } = await import('../src/discord/card.mjs');
    const art = {
        working: 'https://example.org/a.gif',
        parallel: 'https://example.org/b.gif',
        fallback: 'one',
        parallelFallback: 'two',
    };
    const card = activity([event('a', 'x'), event('b', 'x')], { art }, now);

    assert.ok(card);
    assert.equal(fallbackCard(card, art).assets?.large_image, 'two');
    assert.equal(fallbackCard(card, { fallback: art.working }).assets, undefined);
    assert.equal(fallbackCard(card, art).state, card.state);
});

test('button rotation is fair, stable, and resets on visibility changes and idle', () => {
    const view = {};
    const names = ['alpha', 'beta', 'gamma'];
    const verified = new Map(names.map((name) => [name, `owner/${name}`]));
    /**
     * Render an observation at a deterministic point in the rotation.
     *
     * @param {number} ms - Milliseconds since the first sample.
     * @param {string[]} list - Active test repository names.
     * @returns {Card|null} Card for this sample.
     */
    const sample = (ms, list = names) =>
        activity(
            list.map((name) => ({ ...event(name, name), repo: name, time: now + ms })),
            {},
            now + ms,
            null,
            verified,
            view,
        );
    const start = sample(0);

    assert.ok(start?.timestamps);
    const visits = new Map(names.map((name) => [name, 0]));

    for (let ms = 0; ms < 180_000; ms += 6_000) {
        const card = sample(ms, [...names].reverse());

        assert.ok(card?.timestamps && card.buttons);

        if (ms < 60_000) {
            assert.deepEqual(card, start);
        }

        assert.equal(card.details_url, undefined);
        assert.equal(card.timestamps.start, start.timestamps.start);
        assert.equal(card.buttons.length, 2);

        for (const b of card.buttons) {
            assert.equal(b.url, `https://github.com/owner/${b.label}`);
            visits.set(b.label, (visits.get(b.label) ?? 0) + 1);
        }
    }

    assert.deepEqual([...visits.values()], [20, 20, 20]);
    verified.delete('beta');
    const mixed = sample(180_000);

    assert.ok(mixed?.buttons);

    assert.deepEqual(
        mixed.buttons.map((b) => b.label),
        ['alpha', 'gamma'],
    );
    assert.doesNotMatch(JSON.stringify(mixed), /beta/);
    assert.equal(mixed.state, 'Codex · 3 active sessions · 3 projects');
    const pair = sample(186_000, ['alpha', 'beta']);

    assert.ok(pair);
    assert.equal(pair.details_url, undefined);
    const single = sample(192_000, ['gamma']);

    assert.ok(single?.timestamps && single.buttons);
    assert.equal(single.details_url, single.buttons[0].url);
    assert.equal(single.timestamps.start, start.timestamps.start);
    assert.equal(sample(198_000, []), null);
    assert.equal(sample(204_000)?.timestamps?.start, Math.floor((now + 204_000) / 1_000));
    assert.equal(sample(240_000)?.timestamps?.start, Math.floor((now + 240_000) / 1_000));
});

test('overflow details include both current long names and preserve safe labels', () => {
    const view = {};
    const names = ['a', 'b', 'c', 'd', 'e'].map((c) => c.repeat(40));
    const verified = new Map(names.map((n) => [n, `owner/${n}`]));

    for (let ms = 0; ms <= 120_000; ms += 6_000) {
        const rows = names.map((n) => ({ ...event(n, n), repo: n }));
        const card = activity([...rows, event('private', 'secret')], {}, now + ms, null, verified, view);

        assert.ok(card?.buttons);
        assert.ok(card.details.length <= 128);
        assert.match(card.details, /Private projects \(1\).*\+3 more/);

        for (const b of card.buttons) {
            assert.ok(b.label.length <= 32);
            assert.ok(card.details.includes(b.url.slice(b.url.lastIndexOf('/') + 1)));
        }
    }
});

test('member list state and pet hover describe the observed aggregate only', () => {
    const art = { nullSignal: true, working: 'laptop', parallel: 'running' };
    const one = activity([event('first', 'x')], { art }, now);

    assert.equal(one?.assets?.large_text, 'Null Signal · At the laptop · 1 private project');
    const two = activity(
        [{ ...event('first', 'x'), repo: 'known' }, event('second', 'y')],
        { art },
        now,
        null,
        new Map([['known', 'owner/example']]),
    );

    assert.ok(two?.assets && two.timestamps);
    assert.equal(two.assets.large_text, 'Null Signal · Running · 1 public / 1 private projects');
    assert.equal(two.state, 'Codex · 2 active sessions · 2 projects');
    assert.equal(two.status_display_type, 1);
    assert.equal(two.details_url, undefined);
    assert.ok(!('end' in two.timestamps));
});
