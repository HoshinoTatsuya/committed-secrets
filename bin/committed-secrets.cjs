#!/usr/bin/env node
'use strict';
/**
 * Runs the secrets gate. The launch directory is the project root (where
 * `committed-secrets.json` is). Exit code: 0 clean, 1 findings, 2 the gate could
 * not check.
 */
require('../dist/scanner/cli.js');
