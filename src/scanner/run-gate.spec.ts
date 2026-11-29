import { symlinkSync } from 'node:fs';
import { join } from 'node:path';

import { GateHarness } from '../testing/gate-harness';

/**
 * The whole gate: arguments, the sample threshold, paths in the report, refusal texts.
 * Every "could not check" answer is checked by the REASON, not by the code: code 2
 * is given both by a missing path and by a failed read, only the text tells them apart.
 */
const { VALUE } = GateHarness;

describe('gate: arguments and the sample threshold', () => {
  let repo = '';

  beforeEach(() => {
    repo = GateHarness.repo('secrets-run-');
  });

  afterEach(() => {
    GateHarness.remove(repo);
  });

  const commitAll = (): void => {
    GateHarness.git(repo, 'add', '-A');
  };

  it('exactly as many files as the threshold: the sample is sufficient', () => {
    // The configuration and the fixture list are text files of the sample too.
    GateHarness.write(repo, 'a.ts', '\n');
    GateHarness.writeConfig(repo, GateHarness.config(3));
    commitAll();
    expect(GateHarness.run([], repo).status).toBe(0);
    GateHarness.writeConfig(repo, GateHarness.config(4));
    const result = GateHarness.run([], repo);
    expect(result.stderr).toContain('the gate looked at 3 text files (at least 4 needed)');
    expect(result.status).toBe(2);
  });

  it('the .env.example class is recognized by the file name in a subdirectory', () => {
    GateHarness.write(repo, 'deploy/.env.example', 'DB_PASSWORD=\n');
    GateHarness.writeConfig(repo, GateHarness.config(1, ['.env.example']));
    commitAll();
    expect(GateHarness.run([], repo).status).toBe(0);
  });

  it('explicit paths are not judged by the sample threshold', () => {
    GateHarness.write(repo, 'a.env', 'DB_PASSWORD=\n');
    GateHarness.writeConfig(repo, GateHarness.config(1500, ['.ts']));
    const result = GateHarness.run([join(repo, 'a.env')], repo);
    expect(result.stdout).toContain('text files looked at: 1');
    expect(result.status).toBe(0);
  });

  it('an explicit path that does not exist: a reason with the path, not a read stack trace', () => {
    const missing = join(repo, 'missing.env');
    const result = GateHarness.run([missing], repo);
    expect(result.stderr).toContain(`no files: ${missing}`);
    expect(result.status).toBe(2);
  });

  it('an explicit path that is a directory: the same refusal', () => {
    GateHarness.write(repo, 'dir/a.env', '\n');
    const result = GateHarness.run([join(repo, 'dir')], repo);
    expect(result.stderr).toContain(`no files: ${join(repo, 'dir')}`);
    expect(result.status).toBe(2);
  });

  it('--staged together with paths is a refusal with a reason', () => {
    GateHarness.write(repo, 'a.env', '\n');
    const result = GateHarness.run(['--staged', join(repo, 'a.env')], repo);
    expect(result.stderr).toContain('paths are not given together with it');
    expect(result.status).toBe(2);
  });

  it('a path inside the root is relative in the report, outside the root absolute', () => {
    const outside = GateHarness.tempDir('secrets-outside-');
    try {
      GateHarness.write(repo, 'in.env', `API_TOKEN=${VALUE}\n`);
      GateHarness.write(outside, 'out.env', `API_TOKEN=${VALUE}\n`);
      const result = GateHarness.run([join(repo, 'in.env'), join(outside, 'out.env')], repo);
      expect(result.stderr).toContain('\n  in.env:1  API_TOKEN');
      expect(result.stderr).toContain(`\n  ${join(outside, 'out.env')}:1  API_TOKEN`);
      expect(result.status).toBe(1);
    } finally {
      GateHarness.remove(outside);
    }
  });

  it('a finding: a refusal with advice to rotate, the value is not printed', () => {
    GateHarness.write(repo, 'a.env', `API_TOKEN=${VALUE}\n`);
    commitAll();
    const result = GateHarness.run([], repo);
    expect(result.stderr).toContain('REFUSED: literal secrets in committed files.');
    expect(result.stderr).toContain('is compromised: rotate it');
    expect(result.stderr).toContain('leave a substitution');
    expect(`${result.stdout}${result.stderr}`).not.toContain(VALUE);
    expect(result.status).toBe(1);
  });
});

/**
 * The file list comes from git: a deleted but not committed file, a link,
 * a submodule, a binary file and a refusal of git itself are separate answers.
 */
describe('gate: git files', () => {
  let repo = '';

  beforeEach(() => {
    repo = GateHarness.repo('secrets-files-');
  });

  afterEach(() => {
    GateHarness.remove(repo);
  });

  it('a tracked file deleted from disk is skipped, not a read refusal', () => {
    GateHarness.write(repo, 'gone.env', '\n');
    GateHarness.git(repo, 'add', '-A');
    GateHarness.remove(join(repo, 'gone.env'));
    const result = GateHarness.run([], repo);
    expect(result.stdout).toContain('text files looked at: 2');
    expect(result.status).toBe(0);
  });

  it('a symbolic link is not content: neither in the working tree nor in the index', () => {
    const outside = GateHarness.tempDir('secrets-link-');
    try {
      GateHarness.write(outside, 'secret.env', `API_TOKEN=${VALUE}\n`);
      symlinkSync(join(outside, 'secret.env'), join(repo, 'linked.env'));
      // The link content in the index is the target path; here the path looks like a secret.
      symlinkSync(`API_TOKEN=${VALUE}`, join(repo, 'target.env'));
      GateHarness.git(repo, 'add', '-A');

      expect(GateHarness.run([], repo).status).toBe(0);
      expect(GateHarness.run(['--staged'], repo).status).toBe(0);
    } finally {
      GateHarness.remove(outside);
    }
  });

  it('a submodule in the index is not content', () => {
    GateHarness.git(repo, 'add', '-A');
    GateHarness.git(repo, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},vendor/lib`);
    const result = GateHarness.run(['--staged'], repo);
    expect(result.stdout).toContain('No literal secrets');
    expect(result.status).toBe(0);
  });

  it('a binary file (NUL at the start) is not text: neither on disk nor in the index', () => {
    GateHarness.write(
      repo,
      'blob.env',
      Buffer.concat([Buffer.from([0]), Buffer.from(`\nAPI_TOKEN=${VALUE}\n`)]),
    );
    GateHarness.git(repo, 'add', '-A');
    expect(GateHarness.run([], repo).status).toBe(0);
    expect(GateHarness.run(['--staged'], repo).status).toBe(0);
  });

  it('git not found: the reason "no git", code 2', () => {
    const result = GateHarness.run([], repo, { ...process.env, PATH: join(repo, 'no-such-directory') });
    expect(result.stderr).toContain('there is no git in the environment');
    expect(result.status).toBe(2);
  });

  it('git refused: the reason has the command and the git answer', () => {
    GateHarness.write(repo, '.git/HEAD', 'not a ref\n');
    const result = GateHarness.run([], repo);
    expect(result.stderr).toMatch(/REFUSED \(the gate could not check\): git ls-files -z: \S/);
    expect(result.status).toBe(2);
  });
});
