// SPDX-License-Identifier: GPL-3.0-only

import javascript from '@notmike101/eslint-config-js';
import jsdoc from '@notmike101/eslint-config-jsdoc';
import globals from 'globals';

export default [
    { ignores: ['runtime/**'] },
    ...javascript,
    ...jsdoc,
    {
        files: ['**/*.{js,mjs}'],
        languageOptions: { globals: globals.nodeBuiltin },
    },
];
