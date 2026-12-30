// SPDX-License-Identifier: GPL-3.0-only

/** @import { Card } from '../src/contracts.mjs' */

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';

import { frame } from '../src/discord/protocol.mjs';
import { Rpc } from '../src/discord/rpc.mjs';

import { save } from '../src/storage.mjs';
import { parse, record } from '../src/validation.mjs';
import { scratch, copyApp } from './helpers.mjs';

const now = Date.now();

test(
    'real CLI, isolated mock pipe, fragmented READY, PONG, Watching and clear',
    { timeout: 30_000 },
    async (t) => {
        const dir = scratch(t);

        copyApp(dir);
        const pipe = `\\\\.\\pipe\\presence-test-${randomUUID()}`;
        /** @type {number[]} */
        const opcodes = [];
        /** @type {unknown[]} */
        const cards = [];
        const watching = Promise.withResolvers();
        const cleared = Promise.withResolvers();
        const server = net.createServer((socket) => {
            socket.on('error', (error) => assert.equal('code' in error && error.code, 'ECONNRESET'));
            let buf = Buffer.alloc(0);

            socket.on('data', (chunk) => {
                buf = Buffer.concat([buf, chunk]);
                while (buf.length >= 8 && buf.length >= 8 + buf.readUInt32LE(4)) {
                    const op = buf.readUInt32LE();
                    const end = 8 + buf.readUInt32LE(4);
                    const data = parse(buf.subarray(8, end).toString('utf8'));

                    assert.ok(record(data));

                    buf = buf.subarray(end);
                    opcodes.push(op);

                    if (op === 0) {
                        const ready = frame(1, { evt: 'READY' });

                        socket.write(ready.subarray(0, 3));
                        setTimeout(
                            () => socket.write(Buffer.concat([ready.subarray(3), frame(3, { ping: 1 })])),
                            20,
                        );
                    } else if (op === 1) {
                        assert.ok(record(data.args));
                        cards.push(data.args.activity);
                        socket.write(frame(1, { nonce: data.nonce }));

                        if (data.args.activity) {
                            watching.resolve(undefined);
                        } else {
                            cleared.resolve(undefined);
                        }
                    }
                }
            });
        });

        server.listen(pipe);
        await once(server, 'listening');
        t.after(() => server.close());
        const rpc = new Rpc('10000000000000000', [pipe]);

        // @ts-expect-error Playing must fail both the static and runtime Watching checks.
        await assert.rejects(rpc.update({ type: 0, details: 'Example' }));
        // Redirect every connection in the isolated copy, never target Discord.
        fs.writeFileSync(
            path.join(dir, 'mock.mjs'),
            `import net from 'node:net';const connect=net.createConnection;net.createConnection=()=>connect(${JSON.stringify(
                pipe,
            )})`,
        );
        const options = { cwd: dir, windowsHide: true, env: { ...process.env, CODEX_HOME: dir } };
        /**
         * Run the real hook entry point against the isolated worker.
         *
         * @param {string} name - Hook event name.
         */
        const send = (name) => {
            const r = spawnSync(process.execPath, ['hook.mjs'], {
                ...options,
                input: JSON.stringify({
                    session_id: 'synthetic',
                    cwd: 'concealed',
                    hook_event_name: name,
                    prompt: 'sensitive',
                }),
            });

            assert.equal(r.status, 0);
            assert.equal(r.stdout.length, 0);
        };

        send('UserPromptSubmit');
        const events = path.join(dir, 'runtime', 'events');

        assert.doesNotMatch(
            fs.readFileSync(path.join(events, fs.readdirSync(events)[0]), 'utf8'),
            /synthetic|concealed|sensitive/,
        );
        save(path.join(dir, 'config.json'), { applicationId: '10000000000000000' });
        const enabled = path.join(dir, 'runtime', 'enabled');

        save(enabled, true);
        const child = spawn(process.execPath, ['--import', './mock.mjs', 'main.mjs'], options);
        const exited = once(child, 'exit');

        t.after(() => {
            if (child.exitCode === null) {
                child.kill();
            }
        });

        await watching.promise;
        send('Stop');
        await cleared.promise;
        fs.unlinkSync(enabled);
        assert.equal((await exited)[0], 0);
        assert.ok(opcodes.includes(4));
        const first = cards[0];

        assert.ok(record(first) && record(first.timestamps) && typeof first.timestamps.start === 'number');

        assert.ok(
            first.timestamps.start >= Math.floor(now / 1_000)
            && first.timestamps.start <= Math.floor(Date.now() / 1_000),
        );
        assert.deepEqual(cards, [
            {
                type: 3,
                status_display_type: 1,
                details: 'Private projects (1)',
                state: 'Codex · 1 active session · 1 project',
                timestamps: { start: first.timestamps.start },
            },
            null,
        ]);
    },
);

test('reconnect after lost IPC without resending unchanged activity', { timeout: 6_000 }, async (t) => {
    const pipe = `\\\\.\\pipe\\presence-test-${randomUUID()}`;
    let calls = 0;
    /** @type {import('node:net').Socket[]} */
    const peers = [];
    const server = net.createServer((socket) => {
        peers.push(socket);
        socket.on('error', (error) => assert.equal('code' in error && error.code, 'ECONNRESET'));
        socket.on('data', (buf) => {
            if (buf.readUInt32LE() === 0) {
                socket.write(frame(1, { evt: 'READY' }));
            } else {
                calls++;
                const data = parse(buf.subarray(8).toString('utf8'));

                assert.ok(record(data));
                socket.write(
                    frame(1, {
                        nonce: data.nonce,
                        data: {
                            assets: {
                                large_image: calls === 1 ? '10000000000000001' : 'mp:external/example',
                            },
                        },
                    }),
                );
            }
        });
    });

    server.listen(pipe);
    await once(server, 'listening');
    const rpc = new Rpc('10000000000000000', [pipe]);

    t.after(() => {
        rpc.close();
        server.close();
    });
    /** @type {Card} */
    const card = { type: 3, details: 'Example' };

    assert.equal((await rpc.update(card))?.imageId, '10000000000000001');
    await rpc.update(card);
    assert.equal(calls, 1);
    assert.ok(rpc.socket);
    const closed = once(rpc.socket, 'close');

    peers[0].destroy();
    await closed;
    assert.equal((await rpc.update(card))?.proxy, true);
    assert.equal(calls, 2);
    await rpc.update(null);
    assert.equal(calls, 3);
});
