#!/usr/bin/env node
import { runGate } from './run-gate';

// The launch directory is the project root (where committed-secrets.json is).
void runGate(process.argv.slice(2), process.cwd(), {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
}).then((code) => {
  process.exitCode = code;
});
