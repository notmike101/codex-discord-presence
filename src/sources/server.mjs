// SPDX-License-Identifier: GPL-3.0-only

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { digest, project } from '../observations.mjs';
import { originKey, gitOrigin } from '../privacy/github.mjs';

// Connect only to an existing Codex control socket. Never start a daemon or resume a thread.
/**
 * Observe loaded threads over the existing Codex control socket.
 */
class Observer {
    /**
     * Initialize connection and request tracking without starting a server.
     *
     * @param {string} home - Codex data directory.
     */
    constructor(home) {
        this.home = home;
        this.retry = 0;
        this.seq = 0;
        this.pending = new Map();
    }

    /**
     * Release the proxy and settle outstanding reads.
     */
    close() {
        const child = this.child;

        this.child = null;
        child?.kill();

        for (const request of this.pending.values()) {
            request(null);
        }

        this.pending.clear();
        this.retry = Date.now() + 120_000;
    }

    /**
     * Correlate a bounded app-server request with its response.
     *
     * @param {string} method - App-server method.
     * @param {object} params - Read-only request parameters.
     * @returns {Promise<object|null>|null} Result or null when disconnected.
     */
    call(method, params) {
        if (!this.child) {
            return null;
        }

        const id = ++this.seq;

        return new Promise((resolve) => {
            const timer = setTimeout(() => this.close(), 1_800);

            this.pending.set(id, (result) => {
                clearTimeout(timer);
                this.pending.delete(id);
                resolve(result);
            });
            this.child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
        });
    }

    /**
     * Attach to an existing local app-server proxy if available.
     *
     * @returns {Promise<boolean>} Whether the proxy is ready.
     */
    async connect() {
        if (this.child) {
            return true;
        }

        if (Date.now() < this.retry) {
            return false;
        }

        this.retry = Date.now() + 120_000;
        const executable = path.join(
            process.env.LOCALAPPDATA ?? '',
            'Programs',
            'OpenAI',
            'Codex',
            'bin',
            'codex.exe',
        );

        if (
            !fs.existsSync(executable)
            || !fs.existsSync(path.join(this.home, 'app-server-control', 'app-server-control.sock'))
        ) {
            return false;
        }

        const child = spawn(executable, ['app-server', 'proxy'], {
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'ignore'],
            env: { ...process.env, CODEX_HOME: this.home },
        });

        this.child = child;
        /**
         * Ignore delayed disconnects from a replaced proxy.
         */
        const lost = () => {
            if (this.child === child) {
                this.close();
            }
        };

        child.on('error', lost).on('exit', lost);
        child.stdin.on('error', lost);
        child.stdout.on('error', lost);
        createInterface({ input: child.stdout })
            .on('error', lost)
            .on('line', (line) => {
                if (this.child !== child) {
                    return;
                }

                try {
                    const msg = JSON.parse(line);

                    if (!msg.method) {
                        this.pending.get(msg.id)?.(msg.result ?? null);
                    }
                } catch {
                    lost();
                }
            });

        if (
            !(await this.call('initialize', {
                clientInfo: { name: 'presence_reader', title: 'Presence Reader', version: '1.0' },
            }))
            || !this.child
        ) {
            this.close();

            return false;
        }

        child.stdin.write('{"method":"initialized"}\n');

        return true;
    }

    /**
     * Read status and Git metadata without resuming conversations.
     *
     * @returns {Promise<object[]|null>} Loaded thread observations or null if unavailable.
     */
    async snapshot() {
        if (!(await this.connect())) {
            return null;
        }

        const list = await this.call('thread/loaded/list', { limit: 50 });

        if (!Array.isArray(list?.data)) {
            this.close();

            return null;
        }

        const rows = await Promise.all(
            list.data.slice(0, 50).map(async (threadId) => {
                if (typeof threadId !== 'string' || !threadId) {
                    return;
                }

                const response = await this.call('thread/read', { threadId, includeTurns: false });
                const thread = response?.thread;

                if (thread?.id !== threadId || !['active', 'idle'].includes(thread.status?.type)) {
                    return;
                }

                const local = originKey(thread.cwd);
                const url = thread.gitInfo?.originUrl;
                const reported = gitOrigin(url);
                let repo = local;

                if (url !== null && url !== undefined) {
                    repo = local && local !== reported ? undefined : reported;
                }

                return {
                    id: digest(threadId),
                    project: project(thread.cwd),
                    repo,
                    active: thread.status.type === 'active',
                    time: Date.now(),
                };
            }),
        );

        return rows.filter(Boolean);
    }
}

export { Observer };
