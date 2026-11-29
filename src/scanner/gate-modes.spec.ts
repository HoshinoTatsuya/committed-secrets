import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { GateHarness } from '../testing/gate-harness';

/**
 * The 0.5.0 gate modes: configuration checking, counting findings in a fixture entry,
 * the index as the source of the measure in `--staged`, scanning the changes, history,
 * the baseline, machine formats and value masking in all of them.
 */
const { VALUE } = GateHarness;
const OTHER = ['Wk7', 'pL3nB8qR2x'].join('');
const reason = 'a one-off spec container password on 127.0.0.1, set by the test harness';

describe('configuration: field types', () => {
  let repo = '';

  beforeEach(() => {
    repo = GateHarness.repo('secrets-config-');
    GateHarness.git(repo, 'add', '-A');
  });

  afterEach(() => {
    GateHarness.remove(repo);
  });

  it.each([
    ['a string with a separator', '1,500'],
    ['a numeric string', '1500'],
    ['a fraction', 1.5],
    ['negative', -1],
    ['null', null],
  ])('minFiles %s: a "could not check" refusal, not a disabled threshold', (_name, minFiles) => {
    GateHarness.writeConfig(repo, { ...GateHarness.config(1), minFiles });
    const result = GateHarness.run([], repo);
    expect(result.stderr).toContain('minFiles must be an integer from 0');
    expect(result.status).toBe(2);
  });

  it('an unknown key (a typo) is a refusal with the key name', () => {
    GateHarness.writeConfig(repo, { ...GateHarness.config(1), extraPlaceholder: ['x'] });
    const result = GateHarness.run([], repo);
    expect(result.stderr).toContain('has unknown keys: extraPlaceholder');
    expect(result.status).toBe(2);
  });

  it('deliveryPattern that is not a regular expression is a refusal', () => {
    GateHarness.writeConfig(repo, { ...GateHarness.config(1), deliveryPattern: '(' });
    const result = GateHarness.run([], repo);
    expect(result.stderr).toContain('deliveryPattern is not a regular expression');
    expect(result.status).toBe(2);
  });

  it('testCodePatterns: a custom spec form exempts, without it the file is service code', () => {
    GateHarness.write(repo, 'src/db/harness.test.ts', `const password = '${VALUE}';\n`);
    GateHarness.write(
      repo,
      GateHarness.FIXTURES_LIST,
      JSON.stringify([{ file: 'src/db/harness.test.ts', keys: ['password'], reason }]),
    );
    GateHarness.git(repo, 'add', '-A');
    expect(GateHarness.run([], repo).stderr).toContain(
      '#0 src/db/harness.test.ts: a delivery file or service code',
    );
    GateHarness.writeConfig(repo, { ...GateHarness.config(1), testCodePatterns: ['\\.test\\.ts$'] });
    expect(GateHarness.run([], repo).status).toBe(0);
  });

  it.each([['--stagged'], ['--full'], ['--format', 'xml'], ['--since']])(
    'arguments %j: a refusal with a reason, not "no files"',
    (...args) => {
      const result = GateHarness.run(args, repo);
      expect(result.stderr).not.toContain('no files');
      expect(result.stderr).toContain('REFUSED (the gate could not check)');
      expect(result.status).toBe(2);
    },
  );
});

describe('fixture list: an entry exempts specific findings', () => {
  let repo = '';

  beforeEach(() => {
    repo = GateHarness.repo('secrets-count-');
  });

  afterEach(() => {
    GateHarness.remove(repo);
  });

  const withFixtures = (entries: unknown[]) => {
    GateHarness.write(repo, GateHarness.FIXTURES_LIST, JSON.stringify(entries));
    GateHarness.git(repo, 'add', '-A');
    return GateHarness.run([], repo);
  };

  it('a second secret under the same key is a finding, the entry exempts one', () => {
    GateHarness.write(repo, 'test/a.env', `REDIS_PASSWORD=${VALUE}\nREDIS_PASSWORD=${OTHER}\n`);
    const result = withFixtures([{ file: 'test/a.env', keys: ['REDIS_PASSWORD'], reason }]);
    expect(GateHarness.flagged(result.stderr, repo)).toEqual(['test/a.env:2']);
    expect(result.status).toBe(1);
  });

  it('count: 2 exempts both', () => {
    GateHarness.write(repo, 'test/a.env', `REDIS_PASSWORD=${VALUE}\nREDIS_PASSWORD=${OTHER}\n`);
    const result = withFixtures([{ file: 'test/a.env', keys: ['REDIS_PASSWORD'], count: 2, reason }]);
    expect(result.stdout).toContain('fixtures by the list: 2');
    expect(result.status).toBe(0);
  });

  it('count above what was found: the entry is stale, with the numbers', () => {
    GateHarness.write(repo, 'test/a.env', `REDIS_PASSWORD=${VALUE}\n`);
    const result = withFixtures([{ file: 'test/a.env', keys: ['REDIS_PASSWORD'], count: 2, reason }]);
    expect(result.stderr).toContain(
      'test/a.env · REDIS_PASSWORD: 1 finding(s), the entry exempts 2; the entry is stale',
    );
    expect(result.status).toBe(1);
  });

  it.each([[0], [1.5], ['2']])('count %j is a list violation', (count) => {
    GateHarness.write(repo, 'test/a.env', `REDIS_PASSWORD=${VALUE}\n`);
    const result = withFixtures([{ file: 'test/a.env', keys: ['REDIS_PASSWORD'], count, reason }]);
    expect(result.stderr).toContain('count must be an integer from 1');
    expect(result.status).toBe(1);
  });
});

describe('--staged: the measure and the content come from the index', () => {
  let repo = '';

  beforeEach(() => {
    repo = GateHarness.repo('secrets-staged-');
    GateHarness.write(repo, 'test/a.env', `REDIS_PASSWORD=${VALUE}\n`);
  });

  afterEach(() => {
    GateHarness.remove(repo);
  });

  const fixture = [{ file: 'test/a.env', keys: ['REDIS_PASSWORD'], reason }];

  it('a list entry on disk but not in the index does not exempt the commit', () => {
    GateHarness.git(repo, 'add', '-A');
    GateHarness.write(repo, GateHarness.FIXTURES_LIST, JSON.stringify(fixture));
    const staged = GateHarness.run(['--staged'], repo);
    expect(GateHarness.flagged(staged.stderr, repo)).toEqual(['test/a.env:1']);
    expect(staged.status).toBe(1);
    // Control: the working tree is judged by the list from disk.
    expect(GateHarness.run([], repo).status).toBe(0);
    GateHarness.git(repo, 'add', '-A');
    expect(GateHarness.run(['--staged'], repo).status).toBe(0);
  });

  it('the configuration exists only on disk: a "not in the index" refusal', () => {
    const result = GateHarness.run(['--staged'], repo);
    expect(result.stderr).toContain('no committed-secrets.json in the index');
    expect(result.status).toBe(2);
  });

  describe('scanning the changes relative to HEAD', () => {
    beforeEach(() => {
      GateHarness.write(repo, GateHarness.FIXTURES_LIST, JSON.stringify(fixture));
      // The secret is already in history (a commit without the hook): the hook of a new commit does not judge it.
      GateHarness.write(repo, 'deploy/old.env', `API_TOKEN=${VALUE}\n`);
      GateHarness.git(repo, 'add', '-A');
      GateHarness.git(repo, 'commit', '-qm', 'base');
      GateHarness.write(repo, 'src/new.ts', 'export const x = 1;\n');
      GateHarness.git(repo, 'add', 'src/new.ts');
    });

    it('the changes are clean: green, although an unchanged file has a secret', () => {
      const result = GateHarness.run(['--staged'], repo);
      expect(result.stdout).toContain('files in the index: 5, changed ones checked: 2');
      expect(result.status).toBe(0);
    });

    it('--full is the whole index: a finding in an unchanged file', () => {
      const result = GateHarness.run(['--staged', '--full'], repo);
      expect(GateHarness.flagged(result.stderr, repo)).toEqual(['deploy/old.env:1']);
      expect(result.status).toBe(1);
    });

    it('the fixture list changed, the measure is different: the whole index', () => {
      GateHarness.write(repo, GateHarness.FIXTURES_LIST, `${JSON.stringify(fixture, null, 1)}\n`);
      GateHarness.git(repo, 'add', '-A');
      expect(GateHarness.flagged(GateHarness.run(['--staged'], repo).stderr, repo)).toEqual([
        'deploy/old.env:1',
      ]);
    });

    it('the fixture list file is always read: a stale entry is visible', () => {
      GateHarness.write(repo, 'test/a.env', 'REDIS_PASSWORD=\n');
      GateHarness.git(repo, 'commit', '-qam', 'secret removed');
      GateHarness.write(repo, 'src/new.ts', 'export const x = 2;\n');
      GateHarness.git(repo, 'add', 'src/new.ts');
      const result = GateHarness.run(['--staged'], repo);
      expect(result.stderr).toContain('test/a.env · REDIS_PASSWORD: the file has no such finding');
      expect(result.status).toBe(1);
    });

    it('a new secret in the changes is a finding', () => {
      GateHarness.write(repo, 'src/new.ts', `export const apiKey = '${OTHER}';\n`);
      GateHarness.git(repo, 'add', 'src/new.ts');
      expect(GateHarness.flagged(GateHarness.run(['--staged'], repo).stderr, repo)).toEqual(['src/new.ts:1']);
    });
  });
});

describe('history scan', () => {
  let repo = '';
  let first = '';

  beforeEach(() => {
    repo = GateHarness.repo('secrets-history-');
    GateHarness.write(repo, 'deploy/app.env', `API_TOKEN=${VALUE}\n`);
    GateHarness.git(repo, 'add', '-A');
    GateHarness.git(repo, 'commit', '-qm', 'secret');
    first = GateHarness.git(repo, 'rev-parse', 'HEAD').stdout.trim();
    GateHarness.write(repo, 'deploy/app.env', 'API_TOKEN=${API_TOKEN}\n');
    GateHarness.git(repo, 'commit', '-qam', 'secret removed');
  });

  afterEach(() => {
    GateHarness.remove(repo);
  });

  it('a secret removed from the tree is in history, with the commit', () => {
    expect(GateHarness.run([], repo).status).toBe(0);
    const result = GateHarness.run(['--history'], repo);
    expect(GateHarness.flagged(result.stderr, repo)).toEqual(['deploy/app.env:1']);
    expect(result.stderr).toContain(`(commit ${first.slice(0, 12)})`);
    expect(result.stderr).not.toContain(VALUE);
    expect(result.status).toBe(1);
  });

  it('--since <commit>: only after it', () => {
    const result = GateHarness.run(['--since', first], repo);
    expect(result.stdout).toContain('commits looked at: 1');
    expect(result.status).toBe(0);
  });

  it('--since HEAD: an empty range, the sample degenerated', () => {
    const result = GateHarness.run(['--since', 'HEAD'], repo);
    expect(result.stderr).toContain('has no commits');
    expect(result.status).toBe(2);
  });

  it('--since a non-existent commit is a refusal', () => {
    const result = GateHarness.run(['--since', 'no-such-commit'], repo);
    expect(result.stderr).toContain('no such commit');
    expect(result.status).toBe(2);
  });
});

describe('baseline', () => {
  let repo = '';
  const BASELINE = 'committed-secrets.baseline.json';

  beforeEach(() => {
    repo = GateHarness.repo('secrets-baseline-', { ...GateHarness.config(1), baselinePath: BASELINE });
    GateHarness.write(repo, 'deploy/app.env', `API_TOKEN=${VALUE}\n`);
    GateHarness.git(repo, 'add', '-A');
  });

  afterEach(() => {
    GateHarness.remove(repo);
  });

  it('accepted findings are green; the baseline file has no value', () => {
    const write = GateHarness.run(['--write-baseline'], repo);
    expect(write.stdout).toContain('1 entries');
    const text = readFileSync(join(repo, BASELINE), 'utf8');
    expect(text).not.toContain(VALUE);
    expect(JSON.parse(text).findings).toEqual([
      { file: 'deploy/app.env', key: 'API_TOKEN', fingerprint: expect.stringMatching(/^[0-9a-f]{32}$/u) },
    ]);
    GateHarness.git(repo, 'add', '-A');
    const result = GateHarness.run([], repo);
    expect(result.stdout).toContain('by baseline: 1');
    expect(result.status).toBe(0);
  });

  it('a shifted line is the same finding; a new value is a new finding', () => {
    GateHarness.run(['--write-baseline'], repo);
    GateHarness.write(repo, 'deploy/app.env', `# on top\n\nAPI_TOKEN=${VALUE}\n`);
    GateHarness.git(repo, 'add', '-A');
    expect(GateHarness.run([], repo).status).toBe(0);
    GateHarness.write(repo, 'deploy/app.env', `API_TOKEN=${VALUE}\nAPI_TOKEN=${OTHER}\n`);
    const result = GateHarness.run([], repo);
    expect(GateHarness.flagged(result.stderr, repo)).toEqual(['deploy/app.env:2']);
    expect(result.status).toBe(1);
  });

  it('the same place, another value: a new finding', () => {
    GateHarness.run(['--write-baseline'], repo);
    GateHarness.write(repo, 'deploy/app.env', `API_TOKEN=${OTHER}\n`);
    GateHarness.git(repo, 'add', '-A');
    const result = GateHarness.run([], repo);
    expect(GateHarness.flagged(result.stderr, repo)).toEqual(['deploy/app.env:1']);
    expect(result.status).toBe(1);
  });

  it('the secret removed: a baseline entry without a finding is named, but not a refusal', () => {
    GateHarness.run(['--write-baseline'], repo);
    GateHarness.write(repo, 'deploy/app.env', 'API_TOKEN=\n');
    GateHarness.git(repo, 'add', '-A');
    const result = GateHarness.run([], repo);
    expect(result.stdout).toContain('entries without a finding: 1');
    expect(result.status).toBe(0);
  });

  it('no baseline on disk: a "no file" refusal', () => {
    const result = GateHarness.run([], repo);
    expect(result.stderr).toContain(`no file ${join(repo, BASELINE)}`);
    expect(result.status).toBe(2);
  });
});

/**
 * The value does not occur in the output in ANY format: neither raw, nor base64,
 * nor the decoded password from base64, nor hex.
 */
describe('machine formats and masking', () => {
  let repo = '';
  const B64_PAIR = Buffer.from(`ci:${OTHER}`).toString('base64');

  beforeAll(() => {
    repo = GateHarness.repo('secrets-formats-');
    GateHarness.write(
      repo,
      'deploy/app.env',
      [
        `API_TOKEN=${VALUE}`,
        `REGISTRY_AUTH_URL=https://ci:${OTHER}@cr.example.com`,
        `redis-cli -a ${VALUE} ping`,
      ].join('\n'),
    );
    GateHarness.write(repo, 'deploy/config.json', `{"auths":{"cr.example.com":{"auth":"${B64_PAIR}"}}}\n`);
    GateHarness.git(repo, 'add', '-A');
    GateHarness.git(repo, 'commit', '-qm', 'base');
  });

  afterAll(() => {
    GateHarness.remove(repo);
  });

  const leaks = (text: string): string[] =>
    [
      VALUE,
      OTHER,
      B64_PAIR,
      Buffer.from(VALUE).toString('base64'),
      Buffer.from(VALUE).toString('hex'),
    ].filter((shape) => text.includes(shape));

  it.each(['text', 'json', 'sarif', 'gitlab'])(
    '%s: the value occurs neither in stdout nor in stderr',
    (format) => {
      const result = GateHarness.run(['--format', format], repo);
      expect(result.status).toBe(1);
      expect(leaks(`${result.stdout}\n${result.stderr}`)).toEqual([]);
    },
  );

  it.each(['json', 'sarif', 'gitlab'])('%s into a file: no value in the file either', (format) => {
    const result = GateHarness.run(['--format', format, '--output', `report.${format}.json`], repo);
    const text = readFileSync(join(repo, `report.${format}.json`), 'utf8');
    expect(result.status).toBe(1);
    expect(leaks(text)).toEqual([]);
    expect(result.stderr).toContain('REFUSED: literal secrets in committed files.');
  });

  it('SARIF: a result for every finding, the rule, the line, the fingerprint', () => {
    const sarif = JSON.parse(GateHarness.run(['--format', 'sarif'], repo).stdout);
    expect(sarif.version).toBe('2.1.0');
    const results = sarif.runs[0].results as Array<{
      ruleId: string;
      locations: Array<{
        physicalLocation: { artifactLocation: { uri: string }; region: { startLine: number } };
      }>;
      partialFingerprints: Record<string, string>;
    }>;
    expect(
      results.map((result) => [
        result.ruleId,
        result.locations[0]?.physicalLocation.artifactLocation.uri,
        result.locations[0]?.physicalLocation.region.startLine,
      ]),
    ).toEqual([
      ['key-literal', 'deploy/app.env', 1],
      ['url-password', 'deploy/app.env', 2],
      ['command-flag', 'deploy/app.env', 3],
      ['base64-credentials', 'deploy/config.json', 1],
    ]);
    for (const result of results) {
      expect(result.partialFingerprints['committedSecrets/v1']).toMatch(/^[0-9a-f]{32}$/u);
    }
    const ruleIds = (sarif.runs[0].tool.driver.rules as Array<{ id: string }>).map(({ id }) => id);
    expect(ruleIds.sort()).toEqual(['base64-credentials', 'command-flag', 'key-literal', 'url-password']);
  });

  it('GitLab: a vulnerability for every finding, the report type, the HEAD commit', () => {
    const head = GateHarness.git(repo, 'rev-parse', 'HEAD').stdout.trim();
    const report = JSON.parse(GateHarness.run(['--format', 'gitlab'], repo).stdout);
    expect(report.scan.type).toBe('secret_detection');
    expect(report.scan.status).toBe('success');
    const vulnerabilities = report.vulnerabilities as Array<{
      id: string;
      severity: string;
      location: { commit: { sha: string } };
    }>;
    expect(vulnerabilities).toHaveLength(4);
    expect(new Set(vulnerabilities.map(({ id }) => id)).size).toBe(4);
    for (const vulnerability of vulnerabilities) {
      expect(vulnerability.location.commit.sha).toBe(head);
      expect(vulnerability.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u);
      expect(vulnerability.severity).toBe('Critical');
    }
  });
});

describe('file encodings', () => {
  let root = '';

  beforeAll(() => {
    root = GateHarness.tempDir('secrets-utf16-');
    GateHarness.writeConfig(root, GateHarness.config(1));
    const text = `API_TOKEN=${VALUE}\n`;
    GateHarness.write(
      root,
      'le-bom.env',
      Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]),
    );
    GateHarness.write(root, 'le.env', Buffer.from(text, 'utf16le'));
    GateHarness.write(
      root,
      'be-bom.env',
      Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, 'utf16le').swap16()]),
    );
    // Cyrillic in UTF-16 has almost no zero bytes: it is recognized only by the BOM. Data, not prose:
    // the Cyrillic word below (U+043A U+043E U+043C U+043C U+0435 U+043D U+0442 U+0430 U+0440 U+0438 U+0439, "comment").
    GateHarness.write(
      root,
      'ru-le-bom.env',
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from(
          `# ${'\u043a\u043e\u043c\u043c\u0435\u043d\u0442\u0430\u0440\u0438\u0439'.repeat(40)}\n${text}`,
          'utf16le',
        ),
      ]),
    );
    GateHarness.write(
      root,
      'utf8-bom.env',
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)]),
    );
    // A binary file with zeros scattered around is not text.
    GateHarness.write(root, 'blob.env', Buffer.concat([Buffer.from([0, 0, 7, 0, 1]), Buffer.from(text)]));
  });

  afterAll(() => {
    GateHarness.remove(root);
  });

  it('UTF-16 with and without a BOM, UTF-8 with a BOM are text; binary is not', () => {
    const files = ['le-bom.env', 'le.env', 'be-bom.env', 'utf8-bom.env', 'ru-le-bom.env', 'blob.env'];
    const result = GateHarness.run(
      files.map((file) => join(root, file)),
      root,
    );
    expect(GateHarness.flagged(result.stderr, root).sort()).toEqual(
      ['be-bom.env:1', 'le-bom.env:1', 'le.env:1', 'ru-le-bom.env:2', 'utf8-bom.env:1'].sort(),
    );
    expect(result.status).toBe(1);
  });
});
