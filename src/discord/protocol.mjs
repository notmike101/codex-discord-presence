// SPDX-License-Identifier: GPL-3.0-only

/**
 * Encode the little-endian IPC header and JSON payload.
 *
 * @param {number} op - Discord IPC operation code.
 * @param {object} data - Protocol message.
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
 * @param {object} pending - Expected properties of the outstanding request.
 * @param {object} response - Discord response body, absent on clear.
 * @returns {object} Counts, confirmation flags and optional public asset ID.
 */
function acknowledge(pending, response) {
    return {
        type: response?.type,
        proxy: response?.assets?.large_image?.startsWith('mp:') === true,
        imageId: /^\d{17,20}$/.test(response?.assets?.large_image)
            ? response.assets.large_image
            : undefined,
        hasImage: Boolean(response?.assets?.large_image),
        displayMatched: pending.display === 1 ? response?.status_display_type === 1 : undefined,
        tooltipMatched: pending.tooltip
            ? pending.tooltip === response?.assets?.large_text
            : undefined,
        stateMatched: pending.state
            ? pending.state === response?.state
            : undefined,
        startMatched: pending.start
            ? response?.timestamps?.start === pending.start * 1_000
            : undefined,
        detailsLinkMatched: pending.link
            ? response?.details_url === pending.link
            : undefined,
        buttonCount: response?.buttons?.length,
        urlCount: response?.metadata?.button_urls?.length,
        hasButtons: Boolean(response?.buttons?.length),
        hasURLs: Boolean(response?.metadata?.button_urls?.length),
    };
}

export { frame, acknowledge };
