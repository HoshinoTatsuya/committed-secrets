import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { Git } from './git';

/**
 * Where the gate reads its files from (the configuration, the fixture list, the
 * baseline): from the working tree or from the INDEX. The `--staged` hook judges what
 * goes into the commit, and the measure must be the list that is committed as well:
 * a fixture entry added on disk but not added to the index does not
 * exempt a finding of the commit.
 */
export class ConfigSource {
  public constructor(
    public readonly root: string,
    public readonly fromIndex: boolean,
  ) {}

  /** Where it was looked for, for the refusal text. */
  public where(path: string): string {
    return this.fromIndex ? `${path} in the index` : join(this.root, path);
  }

  /** The file content or `null` if there is none. */
  public read(path: string): string | null {
    if (!this.fromIndex) {
      const full = join(this.root, path);
      if (!existsSync(full) || !statSync(full).isFile()) {
        return null;
      }
      return readFileSync(full, 'utf8');
    }
    // `:./path` is a path relative to the launch directory, not the repository root.
    const found = Git.run(this.root, ['rev-parse', '--verify', '--quiet', `:./${path}`], {
      allowFailure: true,
    });
    if (found.status !== 0) {
      return null;
    }
    return Git.run(this.root, ['cat-file', 'blob', found.stdout.toString('utf8').trim()]).stdout.toString(
      'utf8',
    );
  }
}
