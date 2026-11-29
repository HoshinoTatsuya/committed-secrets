import { GateHarness } from '../testing/gate-harness';
import { GateBrokenError } from './gate-broken.error';
import { Git } from './git';

/**
 * The git refusal reason names what to fix: a buffer overflow is not "no
 * git" (previously `--staged` on an index larger than 1 GiB answered exactly that), and
 * a cut-off blob stream is not "no secrets".
 */
describe('git calls', () => {
  let repo = '';

  beforeAll(() => {
    repo = GateHarness.repo('secrets-git-');
    for (let index = 0; index < 50; index += 1) {
      GateHarness.write(repo, `docs/file-${index}.md`, `line ${index}\n`);
    }
    GateHarness.git(repo, 'add', '-A');
  });

  afterAll(() => {
    GateHarness.remove(repo);
  });

  it('output larger than the buffer: ENOBUFS with the size, not "no git"', () => {
    let error: unknown;
    try {
      Git.run(repo, ['ls-files', '-s', '-z'], { maxBuffer: 1024 });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(GateBrokenError);
    expect((error as Error).message).toContain('ENOBUFS');
    expect((error as Error).message).toContain('git ls-files -s -z');
    expect((error as Error).message).toContain('did not fit into the buffer');
    expect((error as Error).message).not.toContain('there is no git');
  });

  it('code ≠ 0: the command and the git answer; allowFailure: an answer, not a refusal', () => {
    expect(() => Git.run(repo, ['rev-parse', '--verify', 'no-such-ref'])).toThrow(
      /git rev-parse --verify no-such-ref: \S/u,
    );
    expect(
      Git.run(repo, ['rev-parse', '--verify', '--quiet', 'none'], { allowFailure: true }).status,
    ).not.toBe(0);
  });

  it('record stream: all paths, exactly once each', async () => {
    const paths: string[] = [];
    for await (const path of Git.records(repo, ['ls-files', '-z'])) {
      paths.push(path);
    }
    expect(paths.filter((path) => path.startsWith('docs/'))).toHaveLength(50);
  });

  it('blob stream: the contents in order; a missing blob is null', async () => {
    const shas = ['docs/file-3.md', 'docs/file-7.md'].map((path) =>
      GateHarness.git(repo, 'rev-parse', `:${path}`).stdout.trim(),
    );
    const contents: Array<string | null> = [];
    for await (const blob of Git.blobs(repo, [shas[0] as string, '1'.repeat(40), shas[1] as string])) {
      contents.push(blob === null ? null : blob.toString('utf8'));
    }
    expect(contents).toEqual(['line 3\n', null, 'line 7\n']);
  });

  it('git refused in the middle of a stream: a refusal, not an empty answer', async () => {
    const read = async () => {
      for await (const _ of Git.records(repo, ['log', 'no-such-branch'])) {
        // read to the end
      }
    };
    await expect(read()).rejects.toThrow(/git log no-such-branch: \S/u);
  });
});
