import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * The secrets gate on fixtures: every form that the simplified check
 * let through (12 of 15 lines) is a finding; next to it is the same
 * form with a substitution, a placeholder or an expression, which must not be
 * a finding. Without the second half the fixture would check "the gate is red on everything".
 *
 * The values are assembled at runtime: a literal in this file would be found by the gate itself on
 * a run over the repository.
 */
const BIN = join(__dirname, '..', 'bin', 'committed-secrets.cjs');
const FIXTURES_LIST = join('src', 'architecture', 'allowlists', 'committed-secret-fixtures.json');

/** The consumer project configuration; the threshold and the classes are parameters. */
const config = (minFiles: number, requiredKinds: string[]) => ({
  minFiles,
  requiredKinds,
  fixturesPath: FIXTURES_LIST,
  deliveryPattern:
    '^(deploy/|docker-compose[^/]*\\.ya?ml$|(?:[^/]*/)*Dockerfile[^/]*$|[^/]*\\.Dockerfile$|\\.gitlab-ci\\.yml$|\\.env\\.example$)',
  serviceCodeRoot: 'src/',
});
const R_KINDS = ['.ts', '.json', '.yml', '.md', '.sh', '.env.example'];
const writeConfig = (dir: string, value: object): void => {
  writeFileSync(join(dir, 'committed-secrets.json'), JSON.stringify(value));
};

/** A value that looks like a real secret: letters of different case and digits. */
const VALUE = ['Zq8', 'vR2mT7xLp4'].join('');
const PREFIXED = ['postgres', 'Q7xK2mLp'].join('');
const PEM = ['-----BEGIN ', 'OPENSSH PRIVATE', ' KEY-----'].join('');
/** Tokens with a known prefix, assembled at runtime so that the gate does not find this file. */
const TAIL36 = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5';
const GITHUB = ['ghp', '_', TAIL36].join('');
const GITLAB = ['glpat', '-', 'Zq8vR2mT7xLp4Wk9Bn3C'].join('');
const SLACK = ['xoxb', '-', '1234567890-abcdefghij'].join('');
const AWS = ['AKIA', '2OGYBAH6QKZXT7NA'].join('');
const GOOGLE = ['AIza', 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q'].join('');
const PGP = ['-----BEGIN ', 'PGP PRIVATE KEY', ' BLOCK-----'].join('');

type Case = { file: string; lines: Array<[line: string, flagged: boolean]> };

const CASES: Case[] = [
  {
    // Environment configuration in a delivery .env file.
    file: 'prod.env',
    lines: [
      [`POSTGRES_PASSWORD=${VALUE}`, true],
      [`REDIS_PASSWORD_PREVIOUS=${VALUE}`, true],
      [`DB_PASS=${PREFIXED}`, true],
      ['POSTGRES_PASSWORD=', false],
      ['POSTGRES_USER=root', false],
    ],
  },
  {
    file: '.env.example',
    lines: [
      [`S3_SECRET_ACCESS_KEY=${VALUE}`, true],
      ['S3_SECRET_ACCESS_KEY=', false],
    ],
  },
  {
    file: 'docker-compose.x.yml',
    lines: [
      [`      POSTGRES_PASSWORD: ${VALUE}`, true],
      [`      - POSTGRES_PASSWORD=${VALUE}`, true],
      [`      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:-${VALUE}}`, true],
      ['      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?not set in .env on the host}', false],
      ['      REDIS_PASSWORD: ${REDIS_PASSWORD}', false],
      ['      REDIS_PASSWORD_PREVIOUS: ${REDIS_PASSWORD_PREVIOUS:-}', false],
      ['      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-local-dev-only}', false],
      ['      secretName: app-secrets', false],
      [`      url: redis://:${VALUE}@redis:6379`, true],
    ],
  },
  {
    // A quoted key: there is a quote between the key and the colon.
    file: 'settings.json',
    lines: [
      [`{"password":"${VALUE}"}`, true],
      [`{ "apiKey": "${VALUE}" }`, true],
      ['{ "passWithNoTests": "falsefalse" }', false],
      // A camelCase property or enum member name whose words
      // name a secret is a description, not a value.
      ['{ "SECRET_ACCESS_KEY": "secretAccessKey" }', false],
      ['{ "isStrongPassword": "isStrongPassword" }', false],
      // Control: camelCase whose words do NOT name a secret is a finding.
      ['{ "password": "correctHorseBattery" }', true],
    ],
  },
  {
    file: 'client.ts',
    lines: [
      [`const dbPassword = '${VALUE}';`, true],
      [`  apiKey: "${VALUE}",`, true],
      [`  token: '${VALUE}',`, true],
      [`  secret_token: '${VALUE}',`, true],
      [`  JWT_SECRET: '${VALUE}',`, true],
      [`  clientSecret: \`${VALUE}\`,`, true],
      [`const url = 'postgres://app:${VALUE}@db:5432/app';`, true],
      ['const password = config.password;', false],
      ['  password: process.env.POSTGRES_PASSWORD,', false],
      ['  token: string;', false],
      ['  const line = "SYSTEM_PASSWORD=" + NEW + "\\n";', false],
      ["  wrapToken: 'vault-wrap-token',", false],
      ["  'vault-wrap-token': '/tmp/wrap',", false],
      ["  return [key, first ? 'token' : 'modifier'];", false],
      ['const example = "postgres://user:password@db:5432/x";', false],
      ['const built = `postgres://${user}:${pass}@${host}`;', false],
    ],
  },
  {
    // Since 0.3.0: a type annotation between the key and the value.
    file: 'typed.ts',
    lines: [
      [`const apiKey: string = '${VALUE}';`, true],
      [`  private readonly dbPassword: string | undefined = "${VALUE}";`, true],
      ['  apiKey: string;', false],
      ['const apiKey: string = process.env.API_KEY ?? "";', false],
    ],
  },
  {
    file: 'settings.py',
    lines: [
      [`password: str = "${VALUE}"`, true],
      ['password: str = os.environ["DB_PASSWORD"]', false],
    ],
  },
  {
    // Since 0.3.0: tokens by shape, under any key, in a URL, without a key.
    file: 'tokens.ts',
    lines: [
      [`  auth: '${GITHUB}',`, true],
      [`const remote = 'https://${GITHUB}@github.com/org/repo.git';`, true],
      [`  headers: { 'PRIVATE-TOKEN': '${GITLAB}' },`, true],
      [`slack.send('${SLACK}');`, true],
      [`  region: 'eu', id: '${AWS}',`, true],
      [`  maps: '${GOOGLE}',`, true],
      [`  Authorization: 'Bearer ${VALUE}',`, true],
      ["  Authorization: 'Bearer ' + token,", false],
      ["  IClientAuth: 'interface',", false],
      ["  const auth = 'https://a.example:80';", false],
      ["  prefix: 'ghp_short',", false],
      [PGP, true],
    ],
  },
  {
    file: 'deploy.sh',
    lines: [
      [`export VAULT_TOKEN=${VALUE}`, true],
      ['           SYSTEM_PASSWORD: .POSTGRES_PASSWORD,', false],
      ['  password: env.POSTGRES_PASSWORD, database: env.POSTGRES_DB });', false],
      [': "${VAULT_ID_TOKEN:?VAULT_ID_TOKEN is missing, the job has no id_tokens}"', false],
      ['TOKEN=$(vault print token)', false],
    ],
  },
  {
    file: 'Dockerfile',
    lines: [
      [`ENV API_KEY=${VALUE}`, true],
      ['ENV API_KEY=${API_KEY}', false],
    ],
  },
  {
    file: '.npmrc',
    lines: [[`//npm.example/:_authToken=${VALUE}`, true]],
  },
  {
    // In Markdown text a pair without quotes is prose, in a code block it is a command.
    file: 'runbook.md',
    lines: [
      ['The field password: passed in the request header', false],
      ['```bash', false],
      [`export VAULT_TOKEN=${VALUE}`, true],
      ['export VAULT_TOKEN=$(cat /run/secrets/token)', false],
      ['```', false],
      [PEM, true],
    ],
  },
];

/** The lines found by the gate: `<file>:<line>` from the report. */
const flaggedOf = (stderr: string, root: string): string[] =>
  stderr
    .split('\n')
    .map((line) => /^ {2}(\S+):(\d+) {2}/.exec(line))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => `${(match[1] ?? '').replace(`${root}/`, '')}:${match[2] ?? ''}`);

const run = (args: string[], cwd: string) =>
  spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', timeout: 30_000 });

/**
 * Without committed-secrets.json it is a refusal: the defaults would judge someone else's
 * repository by someone else's threshold.
 */
describe('project configuration', () => {
  const inTemp = (prefix: string, body: (dir: string) => void): void => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    try {
      body(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('no committed-secrets.json: "could not check" (code 2) with a reason', () => {
    inTemp('secrets-gate-noconf-', (dir) => {
      const result = run([], dir);
      expect(result.stderr).toContain('no committed-secrets.json');
      expect(result.status).toBe(2);
    });
  });

  it('the configuration does not parse: code 2 with the path, not a stack trace', () => {
    inTemp('secrets-gate-badconf-', (dir) => {
      writeFileSync(join(dir, 'committed-secrets.json'), '{ minFiles: 1 ');
      const result = run([], dir);
      expect(result.stderr).toContain('does not parse as JSON');
      expect(result.stderr).not.toContain('Traceback');
      expect(result.status).toBe(2);
    });
  });

  it('extraPlaceholders is not a list of strings: code 2', () => {
    inTemp('secrets-gate-badextra-', (dir) => {
      writeConfig(dir, { ...config(1, []), extraPlaceholders: [1] });
      const result = run([], dir);
      expect(result.stderr).toContain('extraPlaceholders');
      expect(result.status).toBe(2);
    });
  });

  it('a directory outside git: code 2 with the git reason, not a stack trace', () => {
    inTemp('secrets-gate-nogit-', (dir) => {
      writeConfig(dir, config(1, []));
      const result = run([], dir);
      expect(result.stderr).toContain('the gate could not check');
      expect(result.stderr).not.toContain('Traceback');
      expect(result.status).toBe(2);
    });
  });

  it('an explicit path that does not exist: code 2; --staged together with paths: code 2', () => {
    inTemp('secrets-gate-args-', (dir) => {
      writeConfig(dir, config(1, []));
      expect(run([join(dir, 'missing.env')], dir).status).toBe(2);
      expect(run(['--staged', join(dir, 'a.env')], dir).status).toBe(2);
    });
  });
});

describe('secrets gate: the forms it finds and the forms it does not touch', () => {
  let root = '';

  beforeAll(() => {
    // The path is real: the script prints resolved paths, and the macOS $TMPDIR is
    // a link (/var → /private/var).
    root = realpathSync(mkdtempSync(join(tmpdir(), 'secrets-gate-')));
    for (const { file, lines } of CASES) {
      writeFileSync(join(root, file), `${lines.map(([line]) => line).join('\n')}\n`);
    }
    // The dev environment default is a PROJECT placeholder, not a library one (extraPlaceholders).
    writeConfig(root, { ...config(1, []), extraPlaceholders: ['local-dev-only'] });
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('the fixture did not degenerate: every file has a finding, next to allowed forms', () => {
    for (const { file, lines } of CASES) {
      expect([file, lines.some(([, flagged]) => flagged)]).toEqual([file, true]);
    }
    expect(CASES.flatMap(({ lines }) => lines).filter(([, flagged]) => !flagged).length).toBeGreaterThan(20);
  });

  it('the findings are exactly the forbidden lines, a refusal with code 1', () => {
    const result = run(
      CASES.map(({ file }) => join(root, file)),
      root,
    );
    const expected = CASES.flatMap(({ file, lines }) =>
      lines.flatMap(([, flagged], index) => (flagged ? [`${file}:${index + 1}`] : [])),
    );

    expect(flaggedOf(result.stderr, root).sort()).toEqual(expected.sort());
    expect(result.status).toBe(1);
  });

  it('the value does not get into the report: only the key and the length', () => {
    const result = run([join(root, 'prod.env')], root);

    expect(result.stderr).toContain('POSTGRES_PASSWORD: a literal of length 13');
    expect(result.stderr).not.toContain(VALUE);
  });

  /**
   * A repository in miniature: the root is the launch directory, the file list comes from
   * git, the threshold, the classes and the fixture list come from committed-secrets.json.
   */
  describe('a run over the repository: the sample and the fixture list', () => {
    let repo = '';

    const write = (path: string, text: string): void => {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    };
    const git = (...args: string[]) =>
      spawnSync('git', args, { cwd: repo, encoding: 'utf8', timeout: 30_000 });
    const gate = () => run([], repo);

    beforeEach(() => {
      repo = realpathSync(mkdtempSync(join(tmpdir(), 'secrets-gate-repo-')));
      git('init', '-q');
      writeConfig(repo, config(1, []));
      write('test/env/test.env', `REDIS_PASSWORD=${VALUE}\n`);
      write('docker-compose.prod.yml', '    POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?missing}\n');
    });

    afterEach(() => {
      rmSync(repo, { recursive: true, force: true });
    });

    const fixtures = (entries: unknown[]): void => {
      write(FIXTURES_LIST, JSON.stringify(entries));
      git('add', '-A');
    };

    const TEST_ENV_ENTRY = {
      file: 'test/env/test.env',
      keys: ['REDIS_PASSWORD'],
      reason: 'a one-off password of the Redis spec container on 127.0.0.1, set by the harness',
    };

    it('all file classes exist, but there are fewer files than the threshold: a "the sample degenerated" refusal', () => {
      writeConfig(repo, config(1500, R_KINDS));
      for (const path of ['src/a.ts', 'b.json', 'c.yml', 'd.md', 'e.sh', '.env.example']) {
        write(path, '\n');
      }
      fixtures([TEST_ENV_ENTRY]);
      const result = gate();

      expect(result.stderr).toContain('the sample degenerated');
      expect(result.stderr).toContain('missing classes: —:');
      expect(result.status).toBe(2);
    });

    it('more files than the threshold, but without the .ts class: a "the sample degenerated" refusal', () => {
      const floor = 20;
      writeConfig(repo, config(floor, R_KINDS));
      for (let index = 0; index < floor; index += 1) {
        write(`docs/f${index}.md`, '\n');
      }
      for (const path of ['b.json', 'c.yml', 'e.sh', '.env.example']) {
        write(path, '\n');
      }
      fixtures([TEST_ENV_ENTRY]);
      const result = gate();

      expect(result.stderr).toContain('missing classes: .ts:');
      expect(result.status).toBe(2);
    });

    it('fixture list: a delivery file is not exempted, a stale entry is a refusal', () => {
      fixtures([
        {
          file: 'docker-compose.prod.yml',
          keys: ['POSTGRES_PASSWORD'],
          reason: 'an attempt to exempt a delivery file with a fixture list entry with a long reason',
        },
        {
          file: 'test/env/test.env',
          keys: ['REDIS_PASSWORD', 'S3_SECRET_ACCESS_KEY'],
          reason: 'a one-off password of the Redis spec container on 127.0.0.1, set by the harness',
        },
      ]);
      const result = gate();

      expect(result.stderr).toContain('docker-compose.prod.yml: a delivery file');
      expect(result.stderr).toContain(
        'test/env/test.env · S3_SECRET_ACCESS_KEY: the file has no such finding',
      );
      expect(result.status).toBe(1);
    });

    it('a list entry exempts its own finding and only it', () => {
      write('test/db/harness.js', `const url = 'redis://:${VALUE}@127.0.0.1:6379';\n`);
      fixtures([
        {
          file: 'test/env/test.env',
          keys: ['REDIS_PASSWORD'],
          reason: 'a one-off password of the Redis spec container on 127.0.0.1, set by the harness',
        },
      ]);
      const result = gate();

      expect(flaggedOf(result.stderr, repo)).toEqual(['test/db/harness.js:1']);
      expect(result.status).toBe(1);
    });

    /**
     * A hook after `git add -p`: the index has a secret, the disk no longer has it, and
     * the other way round. What goes into the commit is checked.
     */
    it('--staged: a secret in the index, not on disk, is a finding; the working tree check does not see it', () => {
      fixtures([TEST_ENV_ENTRY]);
      write('src/x.ts', `const apiKey = '${VALUE}';\n`);
      git('add', 'src/x.ts');
      write('src/x.ts', 'const apiKey = process.env.API_KEY;\n');

      const staged = run(['--staged'], repo);
      expect(flaggedOf(staged.stderr, repo)).toEqual(['src/x.ts:1']);
      expect(staged.stderr).not.toContain(VALUE);
      expect(staged.status).toBe(1);
      // Control: the working tree is clean: the default mode is green.
      expect(gate().status).toBe(0);
    });

    it('--staged: clean in the index, a secret only on disk: green; the working tree: a finding', () => {
      fixtures([TEST_ENV_ENTRY]);
      write('src/x.ts', 'const apiKey = process.env.API_KEY;\n');
      git('add', 'src/x.ts');
      write('src/x.ts', `const apiKey = '${VALUE}';\n`);

      expect(run(['--staged'], repo).status).toBe(0);
      expect(gate().status).toBe(1);
    });

    it('--staged: the fixture list and the sample threshold work the same way', () => {
      fixtures([TEST_ENV_ENTRY]);
      const result = run(['--staged'], repo);
      expect(result.stdout).toContain('fixtures by the list: 1');
      expect(result.status).toBe(0);
    });

    it('project extraPlaceholders: a full match is not a secret; without an entry it is a finding', () => {
      const LOCAL = ['local', 'dev', 'only'].join('-');
      fixtures([TEST_ENV_ENTRY]);
      write('docker-compose.dev.yml', `    POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:-${LOCAL}}\n`);
      git('add', '-A');

      expect(flaggedOf(gate().stderr, repo)).toEqual(['docker-compose.dev.yml:1']);
      writeConfig(repo, { ...config(1, []), extraPlaceholders: [LOCAL] });
      expect(gate().status).toBe(0);
      // Not a prefix: a value starting with a placeholder is a finding.
      write('docker-compose.dev.yml', `    POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:-${LOCAL}${VALUE}}\n`);
      expect(gate().status).toBe(1);
    });
  });
});
