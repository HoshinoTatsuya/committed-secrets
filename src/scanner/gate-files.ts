import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

import type { FixtureEntry } from './fixture-entry.type';
import { GateBrokenError } from './gate-broken.error';
import type { GateConfig } from './gate-config.type';
import type { GateOptions } from './gate-options.type';
import { CONFIG_NAME } from './load-config';
import type { RepositoryFile } from './repository-files';
import { RepositorySource } from './repository-source';

/**
 * What a run scans. `population` are the paths by which the sample threshold
 * is judged when not all content is read (the hook on changes): index
 * entries, not the files read. `commits` is the number of commits of a history scan.
 */
export class GateFiles {
  public static async select(
    options: GateOptions,
    root: string,
    config: GateConfig,
    fixtures: readonly FixtureEntry[],
  ): Promise<{
    files: AsyncIterable<RepositoryFile> | Iterable<RepositoryFile>;
    population: readonly string[] | null;
    partial: boolean;
    commits: number | null;
    head: string | null;
  }> {
    const head = options.mode === 'paths' ? null : RepositorySource.head(root);
    if (options.mode === 'paths') {
      const explicit = options.paths.map((path) => resolve(path));
      const missing = explicit.filter((path) => !existsSync(path) || !statSync(path).isFile());
      if (missing.length > 0) {
        throw new GateBrokenError(`no files: ${missing.join(', ')}`);
      }
      return {
        // One file at a time: in memory there is one file, not the whole list.
        files: (function* () {
          for (const path of explicit) {
            yield { path, data: readFileSync(path) };
          }
        })(),
        population: null,
        partial: false,
        commits: null,
        head,
      };
    }
    if (options.mode === 'tree') {
      return { files: RepositorySource.tracked(root), population: null, partial: false, commits: null, head };
    }
    if (options.mode === 'history') {
      const { commits, entries } = await RepositorySource.history(root, options.since);
      return {
        files: RepositorySource.blobsOf(root, entries),
        population: null,
        partial: false,
        commits,
        head,
      };
    }
    const entries = await RepositorySource.indexEntries(root);
    if (options.full || head === null) {
      return {
        files: RepositorySource.blobsOf(root, entries),
        population: null,
        partial: false,
        commits: null,
        head,
      };
    }
    // The hook on changes: what did not change already passed the gate at its own commit. An edit
    // of the gate itself (the configuration, the list, the baseline) changes the measure; then
    // the whole index. The fixture list files are always read: otherwise a stale
    // entry would be indistinguishable from an unread one.
    const changed = await RepositorySource.changedPaths(root, head);
    const gateFiles = [CONFIG_NAME, config.fixturesPath, config.baselinePath].filter(
      (path): path is string => path !== null,
    );
    if (gateFiles.some((path) => changed.has(path))) {
      return {
        files: RepositorySource.blobsOf(root, entries),
        population: null,
        partial: false,
        commits: null,
        head,
      };
    }
    const fixtureFiles = new Set(fixtures.map(({ file }) => file));
    const selected = entries.filter(({ path }) => changed.has(path) || fixtureFiles.has(path));
    return {
      files: RepositorySource.blobsOf(root, selected),
      population: entries.map(({ path }) => path),
      partial: true,
      commits: null,
      head,
    };
  }
}
