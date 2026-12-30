// SPDX-License-Identifier: GPL-3.0-only

/** @import { Observation, ConfiguredSettings, Settings, ViewState, Sample, Diagnostics } from './contracts.mjs' */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { activity } from './activity.mjs';
import { Presence } from './discord/presence.mjs';
import { catalogue } from './privacy/github.mjs';
import { feeds } from './sources/feed.mjs';
import { local } from './sources/history.mjs';
import { hooks } from './sources/hooks.mjs';
import { Observer } from './sources/server.mjs';
import { json, save } from './storage.mjs';
import { settings, counts } from './validation.mjs';

const base = path.resolve(import.meta.dirname, '..');
const run = path.join(base, 'runtime');
const file = path.join(base, 'config.json');
const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const observer = new Observer(home);
/** @type {ViewState} */
const view = {};

/**
 * Combine available local evidence and the public catalogue for this poll.
 *
 * @param {Settings} cfg - Local worker configuration.
 * @returns {Promise<Sample>} Source availability and aggregate activity.
 */
async function sample(cfg) {
    const observed = cfg.observeServer === false ? null : await observer.snapshot();
    const now = Date.now();
    let history = 'available';
    /** @type {Observation[]} */
    let events = [];

    try {
        events = local(home, now);
    } catch {
        history = 'unavailable';
    }

    if (cfg.feeds !== false) {
        events.push(...feeds(path.join(run, 'feeds'), now));
    }

    events.push(...hooks(path.join(run, 'events'), now));
    events.push(...(observed ?? []));
    history += observed ? ' + server' : ' / no server';
    const report = cfg.remote === true ? json(path.join(run, 'remote.json')) : null;
    const remote = counts(report) ? report : null;
    /** @type {Map<string,string>} */
    const verified = events.some((e) => e.active && (e.repo || e.privateOnly))
        ? await catalogue(cfg.githubOwner)
        : new Map();

    return { history, card: activity(events, cfg, Date.now(), remote, verified, view) };
}

/**
 * Check the local application ID before connecting.
 *
 * @param {Settings} cfg - Local worker configuration.
 * @returns {cfg is ConfiguredSettings} Whether the worker can publish.
 */
function configured(cfg) {
    return typeof cfg?.applicationId === 'string' && /^\d{17,20}$/.test(cfg.applicationId);
}

/**
 * Acquire the process lock and start the worker polling cycle.
 *
 * @returns {Promise<void>} Initial poll or early exit when already running.
 */
async function start() {
    const lock = path.join(run, 'pid');

    fs.mkdirSync(run, { recursive: true });
    const pid = json(lock);

    if (typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0) {
        try {
            process.kill(pid, 0);

            return;
        } catch {
            /* A dead PID leaves a stale lock. */
        }

        fs.unlinkSync(lock);
    }

    fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
    process.on('exit', () => {
        if (json(lock) === process.pid) {
            fs.unlinkSync(lock);
        }
    });

    /** @type {Presence|undefined} */
    let presence;
    /** @type {string|undefined} */
    let lastStatus;
    let stopping = false;
    /**
     * Request graceful shutdown at the next poll boundary.
     */
    const stop = () => {
        stopping = true;
    };

    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);

    /**
     * Reconcile hot configuration and publish a single sample.
     *
     * @returns {Promise<string>} Current worker status.
     */
    async function tick() {
        const input = json(file);
        const cfg = settings(input) ? input : {};

        if (presence && presence.rpc.app !== cfg?.applicationId) {
            await presence.close();
            presence = undefined;
        }

        if (!configured(cfg)) {
            return 'needs-configuration';
        }

        presence ??= new Presence(cfg.applicationId, run);
        const { history, card } = await sample(cfg);
        const status = await presence.update(card, cfg.art);

        return status.startsWith('watching-') ? status : `${history} / ${status}`;
    }

    /**
     * Schedule the next poll only after all previous work settles.
     *
     * @returns {Promise<void>} Completion of this cycle.
     */
    async function poll() {
        if (stopping || !fs.existsSync(path.join(run, 'enabled'))) {
            observer.close();
            await presence?.close();

            return;
        }

        let status;

        try {
            status = await tick();
        } catch {
            status = 'discord-unavailable';
            presence?.rpc.close();
        }

        if (lastStatus !== status) {
            save(path.join(run, 'health.json'), { status, time: Date.now() });
            lastStatus = status;
        }

        await sleep(6_000);
        setImmediate(poll);
    }

    await poll();
}

/**
 * Collect anonymous diagnostics without connecting to Discord.
 *
 * @returns {Promise<Diagnostics>} Configuration and activity summary.
 */
async function check() {
    const input = json(file);
    const cfg = settings(input) ? input : {};
    const { history, card } = await sample(cfg);

    observer.close();

    return { configured: configured(cfg), history, activity: card?.state?.split(' · ')[1] ?? 'idle' };
}

export { start, check };
