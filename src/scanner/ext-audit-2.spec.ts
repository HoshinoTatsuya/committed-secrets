import { execFileSync } from 'node:child_process';

import { GateHarness } from '../testing/gate-harness';
import { Git } from './git';
import { parseGateOptions } from './parse-gate-options';
import { scanText } from './scan-text';
import { textOf } from './text-of';

/**
 * External audit #2 (17.11.2026): every confirmed form has a pair "finds"
 * (with the finding key) and "does not touch" (the same form without a secret or a similar one where
 * the value is not a secret). The values are assembled at runtime: a literal in
 * the spec would be found by the gate itself.
 */
const j = (...parts: string[]): string => parts.join('');
const b64 = (text: string): string => Buffer.from(text).toString('base64');
const R = j('Zq8vR2mT7x', 'Lp4Kd9Wn3B');

const keysOf = (path: string, text: string): string[] =>
  scanText(path, `${text}\n`, new Set()).map((finding) => `${finding.line}:${finding.key}`);

/** [name, path, text with a secret, findings "line:key", the same path without a secret]. */
const FORMS: Array<[name: string, path: string, found: string, keys: string[], quiet: string]> = [
  [
    'YAML list: `- sh`, `- -c`, the command as a quoted string',
    'docker-compose.yml',
    ['    command:', '      - sh', '      - -c', `      - "redis-cli -a ${R} ping"`].join('\n'),
    ['4:redis-cli -a'],
    ['    command:', '      - sh', '      - -c', '      - "redis-cli -a $REDIS_PASSWORD ping"'].join('\n'),
  ],
  [
    'Kubernetes env: value above name',
    'deploy/app.yml',
    ['        env:', `          - value: ${R}`, '            name: DB_PASSWORD'].join('\n'),
    ['2:DB_PASSWORD'],
    ['        env:', `          - value: ${R}`, '            name: LOG_LEVEL'].join('\n'),
  ],
  [
    'Kubernetes env: a comment after name',
    'deploy/app.yml',
    ['        env:', '          - name: DB_PASSWORD # database password', `            value: ${R}`].join(
      '\n',
    ),
    ['3:DB_PASSWORD'],
    [
      '        env:',
      '          - name: DB_PASSWORD # database password',
      '            value: ${DB_PASSWORD}',
    ].join('\n'),
  ],
  [
    'Kubernetes env: value as a `|` block',
    'deploy/app.yml',
    ['        env:', '          - name: DB_PASSWORD', '            value: |', `              ${R}`].join(
      '\n',
    ),
    ['4:DB_PASSWORD'],
    [
      '        env:',
      '          - name: DB_PASSWORD',
      '            value: |',
      '              ${DB_PASSWORD}',
    ].join('\n'),
  ],
  [
    'a pair on one line: value before name',
    'src/task.ts',
    `const env = [{ value: '${R}', name: 'DB_PASSWORD' }];`,
    ['1:DB_PASSWORD'],
    `const env = [{ value: '${R}', name: 'LOG_LEVEL' }];`,
  ],
  [
    'YAML: `#` inside an unquoted value is part of the value',
    'config/app.yml',
    `db:\n  password: ab#${R}`,
    ['2:password'],
    `db:\n  password: \${DB_PASSWORD} #${R}`,
  ],
  [
    'code: an escaped quote inside a literal',
    'src/db.ts',
    `const password = "ab\\"${R}";`,
    ['1:password'],
    'const password = "ab\\"x";',
  ],
  [
    '.env: an escaped quote in double quotes',
    '.env.example',
    `DB_PASSWORD="ab\\"${R}"`,
    ['1:DB_PASSWORD'],
    'DB_PASSWORD="${DB_PASSWORD}"',
  ],
  [
    'YAML: an escaped quote in double quotes',
    'config/app.yml',
    `db:\n  password: "ab\\"${R}"`,
    ['2:password'],
    'db:\n  password: "ab\\"x"',
  ],
  [
    "YAML: a doubled '' in single quotes",
    'config/app.yml',
    `db:\n  password: 'ab''${R}'`,
    ['2:password'],
    "db:\n  password: 'ab''x'",
  ],
  [
    'code: a literal on the next line after `=` (a formatter line break)',
    'src/db.ts',
    ['const dbPassword =', `  "${R}";`].join('\n'),
    ['2:dbPassword'],
    ['const dbPassword =', '  process.env.DB_PASSWORD;'].join('\n'),
  ],
  [
    'code: a literal on the next line after an object key',
    'src/db.ts',
    ['const config = {', '  password:', `    '${R}',`, '};'].join('\n'),
    ['3:password'],
    ['const config = {', '  password:', '    process.env.DB_PASSWORD,', '};'].join('\n'),
  ],
  [
    'Authorization: a scheme outside the list (ApiKey) in YAML',
    'config/client.yml',
    `headers:\n  Authorization: ApiKey ${R}`,
    ['2:Authorization'],
    'headers:\n  Authorization: ApiKey ${API_KEY}',
  ],
  [
    'Authorization: Bearer in YAML without quotes',
    'config/client.yml',
    `headers:\n  Authorization: Bearer ${R}`,
    ['2:Authorization'],
    'headers:\n  Authorization: Bearer ${TOKEN}',
  ],
  [
    'Authorization: a raw token without a scheme in code',
    'src/client.ts',
    `const headers = { Authorization: '${R}' };`,
    ['1:Authorization'],
    "const headers = { Authorization: 'required' };",
  ],
  [
    'curl -H "Authorization: HMAC …"',
    'scripts/call.sh',
    `curl -H "Authorization: HMAC ${R}" https://api.example.com/`,
    ['1:Authorization'],
    'curl -H "Authorization: HMAC $SIGNATURE" https://api.example.com/',
  ],
  [
    'an argument array with brackets inside a string',
    'src/run.ts',
    `spawn('curl', ['curl', '-u', 'user:${R}', 'http://[::1]:8080']);`,
    ['1:curl -u'],
    "spawn('curl', ['curl', '-u', `user:${process.env.PW}`, 'http://[::1]:8080']);",
  ],
  [
    'array: `sh -c` with `[ ]` inside the command',
    'src/run.ts',
    `execFile('sh', ['sh', '-c', 'if [ -f x ]; then redis-cli -a ${R}; fi']);`,
    ['1:redis-cli -a'],
    "execFile('sh', ['sh', '-c', 'if [ -f x ]; then redis-cli -a \"$PW\"; fi']);",
  ],
  [
    'Markdown, a ```ts block: a default literal',
    'README.md',
    ['```ts', `const dbPassword = process.env.DB_PASSWORD ?? '${R}';`, '```'].join('\n'),
    ['2:dbPassword'],
    ['```ts', 'const dbPassword = process.env.DB_PASSWORD;', '```'].join('\n'),
  ],
  [
    '.npmrc `_auth`: base64 "login:password" is decoded',
    '.npmrc',
    `_auth=${b64(j('deploy:', R))}`,
    ['1:_auth'],
    `_auth=${b64('user:password')}`,
  ],
  [
    '`key: a literal of a neighbouring property`: a key to the right of the first assignment',
    'src/config.ts',
    `const c = { apiKey: getSecret() ?? '${R}' };`,
    ['1:apiKey'],
    'const c = { apiKey: getSecret() };',
  ],
];

describe('external audit #2: forms', () => {
  it.each(FORMS)('%s: finds exactly what is listed', (_name, path, found, keys) => {
    expect(keysOf(path, found)).toEqual(keys);
  });

  it.each(FORMS)('%s: without a secret, silence', (_name, path, _found, _keys, quiet) => {
    expect(keysOf(path, quiet)).toEqual([]);
  });
});

describe('external audit #2: false findings', () => {
  it.each([
    [
      'a literal of a neighbouring argument is not attributed to the key (the expression boundary)',
      'src/config.ts',
      `f({ token: env.TOKEN }, other ?? '${R}');`,
    ],
    [
      'Markdown, a ```ts block: a type annotation under a secret key is not a value',
      'README.md',
      ['```ts', 'interface Options {', '  apiKey: CustomTokenType;', '}', '```'].join('\n'),
    ],
    [
      'Markdown, a ```ts block: an expression assignment is not a value',
      'README.md',
      ['```ts', 'const token = config.tokens?.[parsed.data.tokenId];', '```'].join('\n'),
    ],
    [
      'Authorization in a .env comment with a placeholder and a prose tail',
      '.env.example',
      '# (local run: Authorization=Bearer <key>).',
    ],
    [
      'Authorization: Digest is a parameter list, not one value',
      'config/client.yml',
      'headers:\n  Authorization: Digest username="u", realm="r", nonce="abc123def456"',
    ],
    // A spec text with a template: `${…}` inside quotes is a substitution, not a literal.
    [
      'a substitution in a template under a default literal',
      'src/k.ts',
      "const secret = Buffer.from('${toHex(value)}', 'hex');",
    ],
    [
      'a name/value pair with a non-secret name is not a finding in both orders (previously any value)',
      'deploy/app.yml',
      [
        '        env:',
        '          - name: IMAGE_TAG',
        `            value: ${R}`,
        `          - value: ${R}`,
        '            name: LOG_LEVEL',
      ].join('\n'),
    ],
    [
      'a value without a secret name does not carry over to the name of the next item',
      'deploy/app.yml',
      [
        '        env:',
        `          - value: ${R}`,
        '            name: LOG_LEVEL',
        '          - name: DB_PASSWORD',
        '            value: ${DB_PASSWORD}',
      ].join('\n'),
    ],
    ['Markdown prose: "Password:" and a quoted string below', 'docs/guide.md', `password:\n"${R}"`],
  ])('%s', (_name, path, text) => {
    expect(keysOf(path, text)).toEqual([]);
  });
});

describe('external audit #2: parsing and reading', () => {
  it('UTF-16 BE with a BOM of odd length is text without the last byte, not a RangeError', () => {
    const data = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from([0x00, 0x61, 0x00, 0x62, 0x00])]);
    expect(textOf(data)).toBe('ab');
  });

  it.each([[['--history', '--write-baseline']], [['--since', 'HEAD~1', '--write-baseline']]])(
    '%p is a refusal: a working tree baseline is not written from history',
    (argv) => {
      expect(() => parseGateOptions(argv)).toThrow('--write-baseline');
    },
  );

  it('control: --write-baseline by itself works on the tree', () => {
    expect(parseGateOptions(['--write-baseline']).mode).toBe('tree');
  });

  it('blob reading interrupted while the request is still being written: EPIPE does not become an uncaughtException', async () => {
    const root = GateHarness.repo('cs-epipe-');
    try {
      GateHarness.write(root, 'a.txt', 'a\n');
      GateHarness.git(root, 'add', '-A');
      GateHarness.git(root, 'commit', '-qm', 'a');
      const sha = execFileSync('git', ['rev-parse', 'HEAD:a.txt'], { cwd: root, encoding: 'utf8' }).trim();
      // A request of several megabytes: by the moment of the interruption it is not fully written yet.
      const shas = Array.from({ length: 300_000 }, () => sha);
      const uncaught: unknown[] = [];
      const listener = (error: unknown): void => {
        uncaught.push(error);
      };
      process.prependListener('uncaughtException', listener);
      let read = 0;
      try {
        for await (const blob of Git.blobs(root, shas)) {
          read += blob === null ? 0 : 1;
          break;
        }
        await new Promise((done) => setTimeout(done, 300));
      } finally {
        process.removeListener('uncaughtException', listener);
      }
      expect({ read, uncaught: uncaught.map((error) => (error as NodeJS.ErrnoException).code) }).toEqual({
        read: 1,
        uncaught: [],
      });
    } finally {
      GateHarness.remove(root);
    }
  });
});

describe('external audit #2: the gate from a monorepo subdirectory', () => {
  let monorepo = '';
  let service = '';

  beforeAll(() => {
    monorepo = GateHarness.tempDir('cs-mono-');
    service = `${monorepo}/services/api`;
    GateHarness.git(monorepo, 'init', '-q');
    GateHarness.writeConfig(service, GateHarness.config(1));
    GateHarness.write(service, GateHarness.FIXTURES_LIST, '[]');
    GateHarness.write(service, 'src/a.ts', 'export const a = 1;\n');
    GateHarness.write(monorepo, 'other/readme.txt', 'x\n');
    GateHarness.git(monorepo, 'add', '-A');
    GateHarness.git(monorepo, 'commit', '-qm', 'base');
    GateHarness.write(service, 'src/new.ts', `const dbPassword = "${R}";\n`);
    GateHarness.write(monorepo, 'other/leak.ts', `const dbPassword = "${R}";\n`);
    GateHarness.git(monorepo, 'add', '-A');
  });

  afterAll(() => {
    GateHarness.remove(monorepo);
  });

  it('--staged: the changes in the launch directory are scanned (previously zero changes, green)', () => {
    const result = GateHarness.run(['--staged'], service);
    expect({ status: result.status, flagged: GateHarness.flagged(result.stderr, service) }).toEqual({
      status: 1,
      flagged: ['src/new.ts:1'],
    });
  });

  it('--history: the history of the launch directory, paths from it; the neighbouring service is not judged', () => {
    GateHarness.git(monorepo, 'commit', '-qm', 'leak');
    const result = GateHarness.run(['--history'], service);
    expect({ status: result.status, flagged: GateHarness.flagged(result.stderr, service) }).toEqual({
      status: 1,
      flagged: ['src/new.ts:1'],
    });
  });
});
