import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { GateBrokenError } from './gate-broken.error';
import { Git } from './git';
import type { IndexEntry } from './index-entry.type';
import type { RepositoryFile } from './repository-files';

/**
 * The sample files come from git: the host `.env` is not in git, and secrets in it are legitimate.
 * The content is read one file at a time (the working tree) or as a stream of blobs
 * (the index, history): in memory there is one file, not the repository.
 */
export class RepositorySource {
  /** Entries without text content: a symbolic link, a submodule. */
  private static readonly NON_CONTENT_MODES: ReadonlySet<string> = new Set(['120000', '160000']);

  /** An empty blob/tree in `--raw` output: there is no file on this side. */
  private static readonly NO_OBJECT = /^0+$/u;

  /**
   * git files with working tree content. `git ls-files` shows a deleted and
   * not yet committed file: "could not read" is a separate answer, not a reason
   * to crash. A symbolic link is not content.
   */
  public static async *tracked(root: string): AsyncGenerator<RepositoryFile> {
    for await (const path of Git.records(root, ['ls-files', '-z'])) {
      if (path === '') {
        continue;
      }
      const full = join(root, path);
      let isFile: boolean;
      try {
        isFile = lstatSync(full).isFile();
      } catch {
        continue;
      }
      if (isFile) {
        yield { path, data: readFileSync(full) };
      }
    }
  }

  /** Index entries with content (without links and submodules). */
  public static async indexEntries(root: string): Promise<IndexEntry[]> {
    const entries: IndexEntry[] = [];
    for await (const record of Git.records(root, ['ls-files', '-s', '-z'])) {
      if (record === '') {
        continue;
      }
      const tab = record.indexOf('\t');
      const [mode = '', sha = ''] = record.slice(0, tab).split(' ');
      if (!RepositorySource.NON_CONTENT_MODES.has(mode)) {
        entries.push({ mode, sha, path: record.slice(tab + 1) });
      }
    }
    return entries;
  }

  /** HEAD or `null` if there are no commits yet. */
  public static head(root: string): string | null {
    const result = Git.run(root, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], {
      allowFailure: true,
    });
    return result.status === 0 ? result.stdout.toString('utf8').trim() : null;
  }

  /** Index paths changed relative to HEAD (added, modified, type-changed). */
  public static async changedPaths(root: string, head: string): Promise<Set<string>> {
    const paths = new Set<string>();
    for await (const path of Git.records(root, [
      'diff',
      '--cached',
      '--name-only',
      // Paths are relative to the launch directory and only under it, as in ls-files:
      // without this, from a monorepo subdirectory the paths went from the repository root and
      // none matched the index paths: the changes were silently not scanned.
      '--relative',
      '-z',
      '--no-renames',
      '--diff-filter=d',
      head,
    ])) {
      if (path !== '') {
        paths.add(path);
      }
    }
    return paths;
  }

  /** Record contents streamed, in record order. */
  public static async *blobsOf(
    root: string,
    entries: readonly (IndexEntry & { readonly commit?: string })[],
  ): AsyncGenerator<RepositoryFile> {
    let index = 0;
    for await (const data of Git.blobs(
      root,
      entries.map(({ sha }) => sha),
    )) {
      const entry = entries[index] as IndexEntry & { readonly commit?: string };
      index += 1;
      if (data === null) {
        throw new GateBrokenError(`git cat-file: no blob ${entry.sha} (${entry.path})`);
      }
      yield entry.commit === undefined
        ? { path: entry.path, data }
        : { path: entry.path, data, commit: entry.commit };
    }
  }

  /**
   * History blobs: every (path, blob) once, with the commit where it
   * appeared. `since` is the commit after which to look (`since..HEAD`);
   * `null` means all refs. Merges are against the first parent: an edit
   * made while resolving a conflict is visible too.
   */
  public static async history(
    root: string,
    since: string | null,
  ): Promise<{ commits: number; entries: Array<IndexEntry & { commit: string }> }> {
    if (since !== null) {
      const verified = Git.run(root, ['rev-parse', '--verify', '--quiet', `${since}^{commit}`], {
        allowFailure: true,
      });
      if (verified.status !== 0) {
        throw new GateBrokenError(`--since ${since}: no such commit`);
      }
    }
    const range = since === null ? ['--all'] : [`${since}..HEAD`];
    const entries: Array<IndexEntry & { commit: string }> = [];
    const seen = new Set<string>();
    let commits = 0;
    let commit = '';
    let pending: { mode: string; sha: string } | null = null;
    for await (const raw of Git.records(root, [
      'log',
      ...range,
      '--raw',
      // The history of the launch directory, paths from it (as in ls-files and the fixture list), not of the whole monorepo.
      '--relative',
      '-z',
      '--no-renames',
      '--no-abbrev',
      '--diff-merges=first-parent',
      '--diff-filter=AMT',
      '--format=%x01%H',
    ])) {
      const record = raw.replace(/^\n+/u, '');
      if (pending !== null) {
        const key = `${pending.sha}\0${record}`;
        if (!seen.has(key)) {
          seen.add(key);
          entries.push({ ...pending, path: record, commit });
        }
        pending = null;
      } else if (record.startsWith('\u0001')) {
        commit = record.slice(1).trim();
        commits += 1;
      } else if (record.startsWith(':')) {
        const [, mode = '', , sha = ''] = record.slice(1).split(' ');
        pending =
          RepositorySource.NON_CONTENT_MODES.has(mode) || RepositorySource.NO_OBJECT.test(sha)
            ? null
            : { mode, sha };
        if (pending === null) {
          // The path of this record is skipped: the next record is the path.
          pending = { mode: 'skip', sha: '' };
        }
      }
    }
    return { commits, entries: entries.filter(({ mode }) => mode !== 'skip') };
  }
}
