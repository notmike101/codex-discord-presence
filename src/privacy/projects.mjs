// SPDX-License-Identifier: GPL-3.0-only

/** @import { Observation, Settings, Projects } from '../contracts.mjs' */

import { digest, key } from '../observations.mjs';
import { fingerprint } from './github.mjs';

/**
 * Bind a remote mapping to its source, session and group together.
 *
 * @param {Observation} entry - Input record.
 * @returns {string} Compound lookup digest.
 */
function remoteKey({ origin, id, project }) {
    return digest([origin, id, project].join(':'));
}

/**
 * Require exact remote identity and preserve only approved capitalization.
 *
 * @param {Observation} entry - Hashed snapshot entry.
 * @param {Settings} cfg - Local worker configuration.
 * @returns {string|undefined} Matched repository label.
 */
function remoteLabel(entry, cfg) {
    if (
        entry.source !== 'snapshot'
        || ![entry.origin, entry.id, entry.project].every((v) => typeof v === 'string' && key.test(v))
    ) {
        return;
    }

    const record = cfg.verifiedRemote?.[remoteKey(entry)];

    if (!record || !/^[\dA-Za-z-]+\/[\dA-Za-z][\w.-]{0,39}$/.test(record.repository)) {
        return;
    }

    if (
        typeof record.label === 'string'
        && record.label.toLowerCase() === record.repository.split('/')[1].toLowerCase()
    ) {
        return record.label;
    }
}

/**
 * Resolve consistent project identities and count conflicting groups anonymously.
 *
 * @param {Observation[]} active - Current deduplicated sessions.
 * @param {Settings} cfg - Local worker configuration.
 * @param {Map<string,string>} verified - Current public repositories indexed by origin fingerprint.
 * @returns {Projects} Public labels, links and anonymous count.
 */
function projectsFor(active, cfg, verified) {
    const trusted = typeof cfg.gitSource === 'string' && cfg.gitSource ? digest(cfg.gitSource) : null;
    /** @type {Set<string>} */
    const names = new Set();
    /** @type {Map<string, string>} */
    const links = new Map();
    let privateCount = 0;

    for (const id of new Set(active.map((e) => e.project))) {
        const group = active.filter((e) => e.project === id);
        const labels = new Set(
            group.map((e) => {
                const hasOrigin = e.source === 'snapshot' && e.git !== undefined;
                const alias = e.privateOnly && !hasOrigin ? remoteLabel(e, cfg) : undefined;
                let identity;

                if (alias && cfg.verifiedRemote) {
                    identity = fingerprint(cfg.verifiedRemote[remoteKey(e)].repository);
                } else if (!e.privateOnly) {
                    identity = e.repo;
                } else if (trusted && e.origin === trusted && hasOrigin) {
                    identity = e.git;
                }

                const repo = identity && verified.get(identity);

                if (!repo) {
                    return;
                }

                const label = alias ?? repo.split('/')[1];

                links.set(label, `https://github.com/${repo}`);

                return label;
            }),
        );
        const name = labels.size === 1 ? [...labels][0] : undefined;

        if (typeof name === 'string' && /^[\dA-Za-z][\w +.-]{0,39}$/.test(name)) {
            names.add(name);
        } else {
            privateCount++;
        }
    }

    return { names, links, privateCount };
}

export { remoteKey, projectsFor };
