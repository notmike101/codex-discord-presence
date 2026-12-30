// SPDX-License-Identifier: GPL-3.0-only

import path from 'node:path';
import { digest } from './src/observations.mjs';
import { valid, publish } from './src/sources/feed.mjs';
import { parse, snapshotInput } from './src/validation.mjs';

try {
    const mode = process.argv[2];
    let data;

    if (mode === 'active' || mode === 'stop') {
        const id = process.env.CODEX_THREAD_ID;

        if (!valid(id)) {
            throw new Error();
        }

        // Preserve the legacy on-disk source key across upgrades so Stop clears prior reports.
        data = { source: `doot.${digest(id)}`, sessions: mode === 'stop' ? [] : [{ id }], time: Date.now() };
    } else if (mode === 'snapshot') {
        let input = '';

        process.stdin.setEncoding('utf8');

        for await (const chunk of process.stdin) {
            input += chunk;

            if (input.length > 32_768) {
                throw new Error();
            }
        }

        const snapshot = parse(input);

        if (!snapshotInput(snapshot)) {
            throw new Error('Invalid snapshot');
        }

        data = snapshot;
    } else {
        throw new Error();
    }

    publish(
        path.join(import.meta.dirname, 'runtime', 'feeds'),
        data,
        Date.now(),
        mode === 'active' ? process.cwd() : undefined,
    );
} catch {
    console.error('Presence snapshot rejected');
    process.exitCode = 1;
}
