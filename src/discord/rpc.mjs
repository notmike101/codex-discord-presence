// SPDX-License-Identifier: GPL-3.0-only

/** @import { Card, Acknowledgment, Pending, Handshake, SetActivity } from '../contracts.mjs' */

import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { record, parse } from '../validation.mjs';

import { frame, acknowledge } from './protocol.mjs';

/**
 * Maintain a single local IPC connection with one pending request.
 */
class Rpc {
    /** @type {string|undefined} */
    last;
    /** @type {Pending|null} */
    pending = null;
    /** @type {import('node:net').Socket|null} */
    socket = null;

    /**
     * Validate the application ID before opening a pipe.
     *
     * @param {string} app - Discord application ID.
     * @param {string[]} pipes - Candidate named pipes in connection order.
     */
    constructor(app, pipes = Array.from({ length: 10 }, (_, i) => `\\\\.\\pipe\\discord-ipc-${i}`)) {
        if (!/^\d{17,20}$/.test(app)) {
            throw new Error('Application ID required');
        }

        this.app = app;
        this.pipes = pipes;
    }

    /**
     * Drop the socket and invalidate the last transmitted card.
     */
    close() {
        this.socket?.destroy();
        this.socket = null;
        this.last = undefined;
    }

    /**
     * Try available pipes in order and wait for the READY event.
     *
     * @param {number} index - Next pipe to try.
     * @returns {Promise<void>} Successful handshake.
     */
    async connect(index = 0) {
        const pipe = this.pipes[index];

        if (!pipe) {
            throw new Error('Discord unavailable');
        }

        const socket = net.createConnection(pipe);

        this.socket = socket;
        let buf = Buffer.alloc(0);
        /**
         * Reject pending work only when this socket is still current.
         */
        const end = () => {
            if (socket !== this.socket) {
                return;
            }

            this.close();
            this.pending?.reject(new Error('Disconnected'));
        };

        socket
            .on('error', end)
            .on('close', end)
            .on('data', (chunk) => {
                if (socket !== this.socket) {
                    return;
                }

                buf = Buffer.concat([buf, chunk]);

                try {
                    while (buf.length >= 8) {
                        const op = buf.readUInt32LE();
                        const size = buf.readUInt32LE(4);

                        if (size > 1_048_576 || op === 2) {
                            return end();
                        }

                        if (buf.length < 8 + size) {
                            return;
                        }

                        const data = parse(buf.subarray(8, 8 + size).toString('utf8'));

                        if (!record(data)) {
                            return end();
                        }

                        buf = buf.subarray(8 + size);

                        if (op === 3) {
                            socket.write(frame(4, data));
                        }

                        if (op !== 1 || !this.pending) {
                            continue;
                        }

                        if (data.evt === 'ERROR') {
                            this.pending.reject(new Error('Discord error'));
                        } else if (
                            this.pending.nonce ? data.nonce === this.pending.nonce : data.evt === 'READY'
                        ) {
                            this.pending.resolve(acknowledge(this.pending, data.data));
                        }
                    }
                } catch {
                    end();
                }
            });

        try {
            await this.request(0, { v: 1, client_id: this.app });

            return;
        } catch {
            this.close();

            return this.connect(index + 1);
        }
    }

    /**
     * Send a single request with a bounded reply window.
     *
     * @param {number} op - Discord IPC operation code.
     * @param {Handshake|SetActivity} data - Protocol message.
     * @returns {Promise<Acknowledgment>} Sanitized response fields.
     */
    async request(op, data) {
        /** @type {ReturnType<typeof setTimeout>|undefined} */
        let timer;
        const socket = this.socket;

        if (!socket) {
            throw new Error('Disconnected');
        }

        const card = 'args' in data ? data.args.activity : null;

        try {
            return await new Promise((resolve, reject) => {
                this.pending = {
                    resolve,
                    reject,
                    nonce: 'nonce' in data ? data.nonce : undefined,
                    start: card?.timestamps?.start,
                    link: card?.details_url,
                    display: card?.status_display_type,
                    tooltip: card?.assets?.large_text,
                    state: card?.state,
                };
                timer = setTimeout(() => reject(new Error('Timeout')), 3_000);
                socket.write(frame(op, data));
            });
        } finally {
            clearTimeout(timer);
            this.pending = null;
        }
    }

    /**
     * Send only changed Watching cards and disconnect when idle.
     *
     * @param {Card|null} card - Watching payload or null to clear.
     * @returns {Promise<Acknowledgment|undefined>} Acknowledgment for a transmitted update.
     */
    async update(card) {
        if (card !== null && card.type !== 3) {
            throw new Error('Watching only');
        }

        if (!card && !this.socket) {
            return;
        }

        const serialized = JSON.stringify(card);

        if (serialized === this.last) {
            return;
        }

        try {
            if (!this.socket) {
                await this.connect();
            }

            const ack = await this.request(1, {
                cmd: 'SET_ACTIVITY',
                args: { pid: process.pid, activity: card },
                nonce: randomUUID(),
            });

            this.last = serialized;

            if (!card) {
                this.close();
            }

            return ack;
        } catch (err) {
            this.close();
            throw err;
        }
    }
}

export { Rpc };
