// SPDX-License-Identifier: GPL-3.0-only

/** @import {Settings, RemoteCounts, HookEvent, Snapshot, FeedSession, RemoteMapping, Artwork} from './contracts.mjs' */

/**
 * Narrow an untrusted value before checking its individual fields.
 *
 * @param {unknown} value - External input.
 * @returns {value is Record<string, unknown>} Whether property inspection is safe.
 */
function record(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parse text without giving callers unchecked access to JSON properties.
 *
 * @param {string} text - Serialized JSON.
 * @returns {unknown} Value requiring a boundary check.
 */
function parse(text) {
    return JSON.parse(text);
}

/**
 * Check optional artwork fields before applying the stricter image allowlist.
 *
 * @param {unknown} value - Local artwork options.
 * @returns {value is Artwork} Whether the fields have the required primitive types.
 */
function artwork(value) {
    return (
        record(value)
        && ['working', 'parallel', 'fallback', 'parallelFallback'].every(
            (k) => value[k] === undefined || typeof value[k] === 'string',
        )
        && (value.nullSignal === undefined || typeof value.nullSignal === 'boolean')
    );
}

/**
 * Check remote bindings before looking up public identities.
 *
 * @param {unknown} value - Local mappings.
 * @returns {value is Record<string,RemoteMapping>} Whether every entry has both string fields.
 */
function mappings(value) {
    return (
        record(value)
        && Object.values(value).every(
            (v) => record(v) && typeof v.repository === 'string' && typeof v.label === 'string',
        )
    );
}

/**
 * Check only consumed settings. Leave unknown legacy keys inert.
 *
 * @param {unknown} value - Parsed configuration.
 * @returns {value is Settings} Whether the worker can inspect this configuration.
 */
function settings(value) {
    return (
        record(value)
        && ['applicationId', 'githubOwner', 'gitSource'].every(
            (k) => value[k] === undefined || typeof value[k] === 'string',
        )
        && ['remote', 'feeds', 'observeServer'].every(
            (k) => value[k] === undefined || typeof value[k] === 'boolean',
        )
        && (value.publicProjects === undefined
            || (record(value.publicProjects)
                && Object.values(value.publicProjects).every((label) => typeof label === 'string')))
            && (value.art === undefined || artwork(value.art))
            && (value.verifiedRemote === undefined || mappings(value.verifiedRemote))
    );
}

/**
 * Validate anonymous counts before applying freshness and range checks.
 *
 * @param {unknown} value - Optional legacy report.
 * @returns {value is RemoteCounts} Whether all count fields are numeric.
 */
function counts(value) {
    return (
        record(value)
        && typeof value.time === 'number'
        && typeof value.sessions === 'number'
        && typeof value.projects === 'number'
    );
}

/**
 * Validate the narrow hook fields before hashing.
 *
 * @param {unknown} value - Parsed standard input.
 * @returns {value is HookEvent} Whether the event can be processed.
 */
function hookInput(value) {
    return (
        record(value)
        && typeof value.session_id === 'string'
        && typeof value.hook_event_name === 'string'
        && (value.cwd === undefined || typeof value.cwd === 'string')
        && (value.agent_id === undefined || value.agent_id === null || typeof value.agent_id === 'string')
    );
}

/**
 * Check the shape of one producer observation. Origins still need public verification.
 *
 * @param {unknown} value - Untrusted session.
 * @returns {value is FeedSession} Whether its identity fields are well formed.
 */
function session(value) {
    if (
        !record(value)
        || typeof value.id !== 'string'
        || (value.group !== undefined && typeof value.group !== 'string')
    ) {
        return false;
    }

    const info = value.gitInfo;

    return (
        info === undefined
        || (record(info)
            && [info.originUrl, info.originFingerprint].every(
                (v) => v === undefined || v === null || typeof v === 'string',
            ))
    );
}

/**
 * Require a complete producer snapshot before changing persisted evidence.
 *
 * @param {unknown} value - Parsed producer input.
 * @returns {value is Snapshot} Whether all entries have validated shapes.
 */
function snapshotInput(value) {
    return (
        record(value)
        && typeof value.source === 'string'
        && typeof value.time === 'number'
        && Array.isArray(value.sessions)
        && value.sessions.every(session)
    );
}

export { record, parse, settings, counts, hookInput, snapshotInput };
