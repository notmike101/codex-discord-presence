// SPDX-License-Identifier: GPL-3.0-only

/**
 * Accept only application keys or unsigned public image URLs.
 *
 * @param {unknown} value - Untrusted candidate value.
 * @returns {string|undefined} Approved image reference when valid.
 */
function image(value) {
    if (typeof value !== 'string') {
        return;
    }

    if (/^[\d_a-z-]{1,64}$/.test(value)) {
        return value;
    }

    // Only explicit public asset URLs. Never derive them from event data.
    if (
        /^https:\/\/[\d.a-z-]+\.[a-z]{2,}\/[\w./-]+\.(gif|webp|avif|png|jpg)$/.test(value)
        && value.length <= 256
    ) {
        return value;
    }
}

/**
 * Replace failed media with a static pose or remove the image.
 *
 * @param {object} card - Watching payload with a failed image.
 * @param {object} art - Locally approved image choices.
 * @returns {object} Fallback payload preserving repository links.
 */
function fallbackCard(card, art = {}) {
    const { assets, ...plain } = card;
    const key = (assets?.large_image === art.parallel && image(art.parallelFallback)) || image(art.fallback);

    if (!key || key.includes(':') || key === assets?.large_image) {
        return plain;
    }

    return { ...plain, assets: { ...assets, large_image: key } };
}

/**
 * Format anonymous counts, elapsed time and the current two-button page.
 *
 * @param {object} summary - Input record.
 * @param {Set<string>} summary.names - Verified display names.
 * @param {Map<string,string>} summary.links - Verified URLs by display name.
 * @param {number} summary.privateCount - Number of anonymous project groups.
 * @param {number} summary.sessions - Deduplicated active session count.
 * @param {object} art - Locally approved image choices.
 * @param {number} now - Observation time in Unix milliseconds.
 * @param {object} view - Mutable rotation and elapsed-time state for one worker.
 * @returns {object|null} Watching payload or null after resetting idle state.
 */
function render({ names, links, privateCount, sessions }, art, now, view) {
    if (!sessions) {
        view.last = undefined;

        return null;
    }

    const projects = [...new Map([...names].sort().map((name) => [links.get(name), name])).values()];
    const membership = JSON.stringify(projects.map((name) => links.get(name)));
    const interrupted = view.last === undefined || now < view.last || now - view.last > 30_000;

    if (interrupted) {
        view.start = Math.floor(now / 1_000);
    }

    if (interrupted || membership !== view.membership) {
        view.membership = membership;
        view.pageStart = now;
    }

    view.last = now;
    const offset
        = projects.length > 2 ? (2 * Math.floor((now - view.pageStart) / 60_000)) % projects.length : 0;
    const ordered = projects.slice(offset).concat(projects.slice(0, offset));
    const buttons = ordered.slice(0, 2).map((name) => ({
        label: name.length <= 32 ? name : `${name.slice(0, 19)}...${name.slice(-10)}`,
        url: links.get(name),
    }));
    const parts = privateCount ? [`Private projects (${privateCount})`] : [];

    // Keep details stable when everything fits. Otherwise show the current pair first.
    if ([...parts, ...projects].join(' | ').length <= 128) {
        parts.push(...projects);
    } else {
        let shown = 0;

        for (const name of ordered) {
            if ([...parts, name].join(' | ').length > 110) {
                break;
            }

            parts.push(name);
            shown++;
        }

        parts.push(`+${projects.length - shown} more`);
    }

    const count = projects.length + privateCount;
    const state
        = `Codex · ${
            sessions
        } active session${
            sessions === 1 ? '' : 's'
        } · ${
            count
        } project${
            count === 1 ? '' : 's'}`;
    const card = { type: 3, status_display_type: 1, details: parts.join(' | '), state };

    if (buttons.length) {
        card.buttons = buttons;
    }

    if (projects.length === 1 && !privateCount) {
        card.details_url = buttons[0].url;
    }

    card.timestamps = { start: view.start };

    const asset = (sessions > 1 && image(art.parallel)) || image(art.working) || image(art.fallback);

    if (asset) {
        const pose
            = art.nullSignal === true
                ? `Null Signal · ${
                    sessions > 1 && asset === art.parallel ? 'Running' : 'At the laptop'
                } · `
                : '';
        const summary = [];

        if (projects.length) {
            summary.push(`${projects.length} public`);
        }

        if (privateCount) {
            summary.push(`${privateCount} private`);
        }

        card.assets = {
            large_image: asset,
            large_text: pose + summary.join(' / ') + (count === 1 ? ' project' : ' projects'),
        };
    }

    return card;
}

export { render, fallbackCard };
