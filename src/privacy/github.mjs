// SPDX-License-Identifier: GPL-3.0-only

/** @import { CatalogueCache, CatalogueRequest } from '../contracts.mjs' */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { record } from '../validation.mjs';

const valid = /^[\dA-Za-z-]+\/[\dA-Za-z][\w.-]{0,39}$/;
/**
 * Normalize a repository identity across GitHub transports.
 *
 * @param {string} repo - Canonical owner and repository name.
 * @returns {string} Case-insensitive owner and repository digest.
 */
const fingerprint = (repo) => createHash('sha256').update(repo.toLowerCase()).digest('hex');

// Exact GitHub transports only. Discard credentials, enterprise hosts and URL suffixes.
/**
 * Recognize exact GitHub origins without credentials or query parameters.
 *
 * @param {unknown} value - Untrusted candidate value.
 * @returns {string|undefined} Origin fingerprint when recognized.
 */
function gitOrigin(value) {
    if (typeof value !== 'string' || /\s/.test(value)) {
        return;
    }

    const repo = value
        .match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)(.+)$/i)?.[1]
        .replace(/\.git$/i, '');

    if (repo && valid.test(repo)) {
        return fingerprint(repo);
    }
}

// Only a simple, exact local checkout. No git execution, includes, redirects or UNC access.
/**
 * Inspect only a conventional checkout with one simple origin.
 *
 * @param {unknown} cwd - Reported checkout directory.
 * @returns {string|undefined} Local origin fingerprint when available.
 */
function originKey(cwd) {
    if (typeof cwd !== 'string' || !/^(?:\\\\\?\\)?[a-z]:[/\\]/i.test(cwd)) {
        return;
    }

    try {
        const git = path.join(cwd, '.git');
        const file = path.join(git, 'config');

        if (
            !fs.lstatSync(git).isDirectory()
            || !fs.lstatSync(file).isFile()
            || fs.statSync(file).size > 65_536
        ) {
            return;
        }

        const text = fs.readFileSync(file, 'utf8');

        if (/^\s*\[(include|url\s)/im.test(text)) {
            return;
        }

        const origin = text.split(/^\s*\[/m).filter((s) => /^remote "origin"]\s*$/im.test(s));

        if (origin.length !== 1) {
            return;
        }

        const urls = origin[0].split(/\r?\n/).filter((l) => /^\s*url\s*=/i.test(l));

        if (urls.length !== 1) {
            return;
        }

        return gitOrigin(urls[0].trim().replace(/^url\s*=\s*/i, ''));
    } catch {
        /* Ignore an unavailable input and continue. */
    }
}

/** @type {CatalogueCache|undefined} */
let cache;

/**
 * Cache only verified public owner repositories and fail closed on refresh errors.
 *
 * @param {string|undefined} owner - Approved public GitHub account.
 * @param {CatalogueRequest} request - Fetch implementation for the public catalogue.
 * @param {() => number} clock - Clock returning Unix milliseconds.
 * @returns {Promise<Map<string,string>>} Current fingerprint to repository map.
 */
async function catalogue(owner, request = fetch, clock = Date.now) {
    if (typeof owner !== 'string' || !/^[\dA-Za-z-]{1,39}$/.test(owner)) {
        return new Map();
    }

    const ownerKey = owner.toLowerCase();

    if (cache?.owner === owner && cache.until > clock()) {
        return cache.repos;
    }

    /** @type {Map<string,string>} */
    const repos = new Map();

    try {
        const signal = AbortSignal.timeout(4_000);

        /**
         * Follow public catalogue pagination within the shared request deadline.
         *
         * @param {number} page - One-based GitHub result page.
         * @returns {Promise<number>} Total number of pages consumed.
         */
        async function loadPage(page) {
            const res = await request(
                `https://api.github.com/users/${owner}/repos?type=owner&per_page=100&page=${page}`,
                { signal, redirect: 'error' },
            );

            if (!res.ok) {
                throw new Error();
            }

            const items = await res.json();

            if (!Array.isArray(items)) {
                throw new TypeError('Invalid catalogue');
            }

            for (const item of items) {
                if (!record(item) || typeof item.full_name !== 'string') {
                    continue;
                }

                if (
                    item.private !== false
                    || item.visibility !== 'public'
                    || !valid.test(item.full_name)
                    || item.full_name.split('/')[0].toLowerCase() !== ownerKey
                ) {
                    continue;
                }

                repos.set(fingerprint(item.full_name), item.full_name);
            }

            if (page < 6 && res.headers.get('link')?.includes('rel="next"')) {
                return loadPage(page + 1);
            }

            return page;
        }

        const pages = await loadPage(1);

        cache = { owner, repos, until: clock() + pages * 90_000 };
    } catch {
        repos.clear();
        cache = { owner, repos, until: clock() + 120_000 };
    }

    return repos;
}

export { catalogue, gitOrigin, originKey, fingerprint };
