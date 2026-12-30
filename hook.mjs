// SPDX-License-Identifier: GPL-3.0-only

import path from 'node:path';
import { hook } from './src/sources/hooks.mjs';

// Fail open. Never log hook input, return tool instructions or block Codex.
try {
    let body = '';

    process.stdin.setEncoding('utf8');

    for await (const chunk of process.stdin) {
        if (body.length <= 4_194_304) {
            body += chunk;
        }
    }

    if (body.length <= 4_194_304) {
        hook(path.join(import.meta.dirname, 'runtime', 'events'), JSON.parse(body), Date.now());
    }
} catch {
    /* Ignore an unavailable input and continue. */
}
