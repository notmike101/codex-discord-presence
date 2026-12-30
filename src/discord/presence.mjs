// SPDX-License-Identifier: GPL-3.0-only

/** @import { Artwork, Card } from '../contracts.mjs' */

import path from 'node:path';
import { save } from '../storage.mjs';
import { fallbackCard } from './card.mjs';
import { Rpc } from './rpc.mjs';

/**
 * Manage client compatibility and media retry state for one Discord application.
 */
class Presence {
    basic = false;
    retryAt = 0;
    /**
     * Bind the RPC client to the local acknowledgment directory.
     *
     * @param {string} app - Discord application ID.
     * @param {string} run - Worker runtime directory.
     */
    constructor(app, run) {
        this.rpc = new Rpc(app);
        this.run = run;
    }

    /**
     * Clear the owned activity before disconnecting.
     *
     * @returns {Promise<void>} Completion of best-effort cleanup.
     */
    async close() {
        try {
            await this.rpc.update(null);
        } catch {
            /* Disconnect also clears this process's presence. */
        }

        this.rpc.close();
    }

    /**
     * Retry rejected display fields once and persist only safe acknowledgment metadata.
     *
     * @param {Card|null} value - Current activity or null to clear.
     * @returns {Promise<void>} Completion after media validation.
     */
    async send(value) {
        const compatible = value && {
            type: value.type,
            details: value.details,
            state: value.state,
            buttons: value.buttons,
            assets: value.assets,
        };
        let ack;

        try {
            ack = await this.rpc.update(this.basic ? compatible : value);
        } catch (error) {
            if (this.basic || !value || !(error instanceof Error) || error.message !== 'Discord error') {
                throw error;
            }

            ack = await this.rpc.update(compatible);
            this.basic = true;
        }

        if (!ack || !value) {
            return;
        }

        save(path.join(this.run, 'last-ack.json'), { time: Date.now(), ...ack });

        if (value.assets && !ack.hasImage) {
            throw new Error('Missing asset');
        }

        if (value.assets?.large_image.startsWith('https://') && !ack.proxy) {
            throw new Error('Media proxy unavailable');
        }
    }

    /**
     * Publish one aggregate and temporarily avoid retrying rejected images.
     *
     * @param {Card|null} card - Watching payload or null to clear.
     * @param {Artwork|undefined} art - Locally approved image choices.
     * @returns {Promise<string>} Resulting health status.
     */
    async update(card, art) {
        const image = card?.assets?.large_image;

        if (!image || image !== this.failedImage || Date.now() >= this.retryAt) {
            try {
                await this.send(card);

                return card ? 'watching' : 'idle';
            } catch (error) {
                if (!image) {
                    throw error;
                }

                this.failedImage = image;
                this.retryAt = Date.now() + 300_000;
            }
        }

        const fallback = fallbackCard(card, art);

        if (fallback.assets) {
            try {
                await this.send(fallback);

                return 'watching-static';
            } catch {
                delete fallback.assets;
            }
        }

        await this.send(fallback);

        return 'watching-without-art';
    }
}
export { Presence };
