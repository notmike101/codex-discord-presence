// SPDX-License-Identifier: GPL-3.0-only

/** @import { Acknowledgment, Pending } from '../contracts.mjs' */

import { record } from '../validation.mjs';

/**
 * Encode the little-endian IPC header and JSON payload.
 *
 * @param {number} op - Discord IPC operation code.
 * @param {unknown} data - Protocol message.
 * @returns {Buffer} Complete Discord frame.
 */
function frame(op, data) {
    const body = Buffer.from(JSON.stringify(data));
    const head = Buffer.alloc(8);

    head.writeUInt32LE(op);
    head.writeUInt32LE(body.length, 4);

    return Buffer.concat([head, body]);
}

/**
 * Project replies into safe local diagnostics. Never log the raw user or activity payload.
 *
 * @param {Pending} pending - Expected properties of the outstanding request.
 * @param {unknown} input - Discord response body, absent on clear.
 * @returns {Acknowledgment} Counts, confirmation flags and optional public asset ID.
 */
function acknowledge(pending, input) {
    const response = record(input) ? input : {};
    const assets = record(response.assets) ? response.assets : {};
    const image = typeof assets.large_image === 'string' ? assets.large_image : '';
    const start = record(response.timestamps) ? response.timestamps.start : undefined;
    const urls = record(response.metadata) ? response.metadata.button_urls : undefined;
    const urlCount = Array.isArray(urls) ? urls.length : undefined;
    const buttonCount = Array.isArray(response.buttons) ? response.buttons.length : undefined;

    return {
        type: typeof response.type === 'number' ? response.type : undefined,
        proxy: image?.startsWith('mp:') === true,
        imageId: /^\d{17,20}$/.test(image) ? image : undefined,
        hasImage: Boolean(image),
        displayMatched: pending.display === 1 ? response.status_display_type === 1 : undefined,
        tooltipMatched: pending.tooltip ? pending.tooltip === assets.large_text : undefined,
        stateMatched: pending.state ? pending.state === response.state : undefined,
        startMatched: pending.start ? start === pending.start * 1_000 : undefined,
        detailsLinkMatched: pending.link ? response.details_url === pending.link : undefined,
        buttonCount,
        urlCount,
        hasButtons: Boolean(buttonCount),
        hasURLs: Boolean(urlCount),
    };
}

export { frame, acknowledge };
