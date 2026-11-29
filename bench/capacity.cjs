'use strict';
/**
 * Scan speed measurement. Run: `pnpm build && node bench/capacity.cjs [project root …]`.
 *
 *  1. `scanText` on synthetic input: ordinary code, a config, and the strings worst for regular
 *     expressions: a megabyte minified line, a long base64,
 *     a repeated `key=` without a value (a catastrophic backtracking check);
 *  2. with arguments, the whole gate on real projects (the working tree, read
 *     only), as in CI.
 */
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { performance } = require('node:perf_hooks');
const { scanText } = require('../dist/scanner/scan-text.js');

const placeholders = new Set();

function rate(label, shown, text) {
  const started = performance.now();
  const findings = scanText(shown, text, placeholders);
  const seconds = (performance.now() - started) / 1000;
  const megabytes = Buffer.byteLength(text) / 1024 / 1024;
  console.log(
    `${label}: ${megabytes.toFixed(1)} MB in ${seconds.toFixed(2)} s (${(megabytes / seconds).toFixed(1)} MB/s), ${findings.length} finding(s)`,
  );
}

function synthetic() {
  console.log('## scanText');
  const code = Array.from(
    { length: 200_000 },
    (_, i) => `  const value${i} = await this.repository.findOne({ where: { id: input.id${i} } });\n`,
  ).join('');
  rate('TS code', 'src/service.ts', code);
  const config = Array.from({ length: 200_000 }, (_, i) => `SERVICE_${i}_URL=http://service-${i}:8080/path\n`).join('');
  rate('config .env.example', 'deploy/.env.example', config);
  rate('minified line 1 MB', 'dist/app.min.js', `${'a.b=function(c){return c+1};'.repeat(36_000)}\n`);
  rate('base64 in one line 2 MB', 'src/fixture.ts', `const blob = '${'QUJDREVGR0g'.repeat(190_000)}';\n`);
  rate('repeated "key=" without a value, 1 MB', 'config.yml', `${'key='.repeat(260_000)}\n`);
  rate('repeated "password: " in a line, 1 MB', 'config.yml', `${'password: '.repeat(100_000)}\n`);
}

function gate(root) {
  const bin = join(__dirname, '..', 'bin', 'committed-secrets.cjs');
  const started = performance.now();
  let code = 0;
  try {
    execFileSync(process.execPath, [bin], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    code = error.status;
  }
  const files = execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean).length;
  console.log(`${root}: ${files} git file(s), gate ${((performance.now() - started) / 1000).toFixed(2)} s, code ${code}`);
}

synthetic();
for (const root of process.argv.slice(2)) {
  gate(root);
}
