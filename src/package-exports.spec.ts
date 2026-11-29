import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The package is a CLI only: there is no programmatic entry, and `exports` closes the
 * `dist/*` files from import (the gate does not promise their stability). The executable
 * runs by the path from `bin`: the exports map does not affect it.
 */
const ROOT = join(__dirname, '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  exports: Record<string, string>;
  bin: Record<string, string>;
};

describe('package exports map', () => {
  it('there are no programmatic entries: only package.json', () => {
    expect(manifest.exports).toEqual({ './package.json': './package.json' });
  });

  it('the executable exists and loads the built scanner', () => {
    const bins = Object.values(manifest.bin);
    expect(bins).toHaveLength(1);
    const bin = join(ROOT, bins[0] as string);
    expect(existsSync(bin)).toBe(true);
    expect(readFileSync(bin, 'utf8')).toContain("require('../dist/scanner/cli.js')");
    expect(existsSync(join(ROOT, 'src', 'scanner', 'cli.ts'))).toBe(true);
  });
});
