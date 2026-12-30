// SPDX-License-Identifier: GPL-3.0-only

import path from 'node:path';
import { project } from './src/observations.mjs';
import { check, start } from './src/worker.mjs';

if (process.argv[2] === '--check') {
    console.info(JSON.stringify(await check()));
} else if (process.argv[2] === '--project-key' && process.argv[3]) {
    console.info(project(path.resolve(process.argv[3])));
} else {
    await start();
}
