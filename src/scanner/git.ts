import { spawn, spawnSync } from 'node:child_process';

import { GateBrokenError } from './gate-broken.error';

/**
 * git calls. A refusal is a `GateBrokenError` with a REASON: "git not found",
 * "output above the ceiling" (ENOBUFS) and "git answered with an error" are fixed
 * differently, and "no git" on a buffer overflow sends you to fix the wrong thing.
 * Large outputs (the file list, history, blob contents) are streamed: memory
 * does not grow with the repository size.
 */
export class Git {
  /** The ceiling of synchronous output: short answers (rev-parse, one configuration blob). */
  public static readonly SYNC_MAX_BUFFER = 64 * 1024 * 1024;

  private static readonly MISSING = 'there is no git in the environment, and the file list is taken from it.';

  /** A short call. `allowFailure`: a code ≠ 0 is not a refusal but an answer (`rev-parse --verify`). */
  public static run(
    root: string,
    args: readonly string[],
    options: { readonly maxBuffer?: number; readonly allowFailure?: boolean } = {},
  ): { readonly status: number; readonly stdout: Buffer } {
    const maxBuffer = options.maxBuffer ?? Git.SYNC_MAX_BUFFER;
    const result = spawnSync('git', args, { cwd: root, maxBuffer });
    if (result.error !== undefined) {
      throw Git.spawnError(args, result.error, maxBuffer);
    }
    const status = result.status ?? 1;
    if (status !== 0 && options.allowFailure !== true) {
      throw Git.statusError(args, status, result.stderr.toString('utf8'));
    }
    return { status, stdout: result.stdout };
  }

  /** Output records separated by NUL (`ls-files -z`, `log -z`), streamed. */
  public static async *records(root: string, args: readonly string[]): AsyncGenerator<string> {
    const child = spawn('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    const stop = { requested: false };
    const done = Git.completion(child, args, stop);
    let carry: Buffer = Buffer.alloc(0);
    try {
      for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
        carry = carry.length === 0 ? chunk : Buffer.concat([carry, chunk]);
        let start = 0;
        let end = carry.indexOf(0, start);
        while (end !== -1) {
          yield carry.subarray(start, end).toString('utf8');
          start = end + 1;
          end = carry.indexOf(0, start);
        }
        carry = carry.subarray(start);
      }
      await done;
    } finally {
      stop.requested = true;
      child.kill();
    }
    if (carry.length > 0) {
      yield carry.toString('utf8');
    }
  }

  /**
   * Blob contents one by one, in the requested order (`cat-file --batch`): in
   * memory there is one blob, not the whole index. `null` means the blob is not in the database.
   */
  public static async *blobs(root: string, shas: readonly string[]): AsyncGenerator<Buffer | null> {
    if (shas.length === 0) {
      return;
    }
    const args = ['cat-file', '--batch'];
    const child = spawn('git', args, { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
    const stop = { requested: false };
    const done = Git.completion(child, args, stop);
    // The request is written while the answer is read: a consumer that stopped reading
    // (an exception finding, a cut-off answer) kills git, and the unwritten request
    // gets EPIPE. Without a listener this is an uncaughtException: the process crashes with
    // code 1, that is, "secrets found". The refusal reason will be told by completion.
    child.stdin.on('error', () => undefined);
    // Writing is a separate task: git writes the answer while reading the request, and
    // writing the whole request sequentially before reading the answer would stall.
    const writing = (async () => {
      for (let start = 0; start < shas.length; start += 1024) {
        const ok = child.stdin.write(`${shas.slice(start, start + 1024).join('\n')}\n`);
        if (!ok) {
          await new Promise<void>((resolve) => {
            child.stdin.once('drain', resolve);
          });
        }
      }
      child.stdin.end();
    })();
    writing.catch(() => undefined);
    const chunks: Buffer[] = [];
    let buffered = 0;
    let need = -1;
    let index = 0;
    const take = (size: number): Buffer => {
      const all = chunks.length === 1 ? (chunks[0] as Buffer) : Buffer.concat(chunks, buffered);
      chunks.length = 0;
      const head = all.subarray(0, size);
      const rest = all.subarray(size);
      if (rest.length > 0) {
        chunks.push(rest);
      }
      buffered = rest.length;
      return head;
    };
    try {
      for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
        chunks.push(chunk);
        buffered += chunk.length;
        for (;;) {
          if (need === -1) {
            const joined = chunks.length === 1 ? (chunks[0] as Buffer) : Buffer.concat(chunks, buffered);
            chunks.length = 0;
            chunks.push(joined);
            const newline = joined.indexOf(0x0a);
            if (newline === -1) {
              break;
            }
            const header = take(newline + 1)
              .toString('utf8')
              .trim()
              .split(' ');
            const sha = shas[index] ?? '';
            if (header[0] !== sha) {
              throw new GateBrokenError(`git cat-file: unexpected answer for ${sha}`);
            }
            if (header[1] === 'missing') {
              index += 1;
              yield null;
              continue;
            }
            need = Number(header[2]) + 1;
          }
          if (buffered < need) {
            break;
          }
          const data = take(need).subarray(0, need - 1);
          need = -1;
          index += 1;
          yield data;
        }
      }
      await done;
      await writing;
    } finally {
      stop.requested = true;
      child.kill();
    }
    if (index !== shas.length) {
      throw new GateBrokenError(`git cat-file: the answer was cut off at ${index} of ${shas.length} blobs`);
    }
  }

  /**
   * Process completion. A stop at OUR request (the consumer stopped
   * reading) is not a refusal; any other signal or a code ≠ 0 is a refusal: a cut-off
   * output would read as "no secrets".
   */
  private static completion(
    child: ReturnType<typeof spawn>,
    args: readonly string[],
    stop: { readonly requested: boolean },
  ): Promise<void> {
    const stderr: Buffer[] = [];
    child.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk));
    const result = new Promise<void>((resolve, reject) => {
      child.once('error', (error) => reject(Git.spawnError(args, error, 0)));
      child.once('close', (code, signal) => {
        if (code === 0 || (stop.requested && signal !== null)) {
          resolve();
        } else {
          reject(Git.statusError(args, code ?? 1, Buffer.concat(stderr).toString('utf8')));
        }
      });
    });
    result.catch(() => undefined);
    return result;
  }

  private static spawnError(args: readonly string[], error: Error, maxBuffer: number): GateBrokenError {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return new GateBrokenError(Git.MISSING);
    }
    if (code === 'ENOBUFS') {
      return new GateBrokenError(
        `git ${args.join(' ')}: output above ${Math.round(maxBuffer / 1024 / 1024)} MiB (ENOBUFS); git exists, the answer did not fit into the buffer`,
      );
    }
    return new GateBrokenError(`git ${args.join(' ')}: ${error.message}`);
  }

  private static statusError(args: readonly string[], status: number, stderr: string): GateBrokenError {
    const reason = stderr.trim();
    return new GateBrokenError(`git ${args.join(' ')}: ${reason || `code ${String(status)}`}`);
  }
}
