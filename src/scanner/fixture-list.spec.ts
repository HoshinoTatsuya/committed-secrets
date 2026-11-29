import { GateHarness } from '../testing/gate-harness';
import { MIN_REASON_LENGTH } from './fixture-list';

/**
 * The fixture list is an exception from the gate, so it is checked more strictly than
 * code: the reason is no shorter than the threshold, an entry is an object with keys, a delivery file and
 * service code are not exempted. Every rule has its own check, next to it is
 * an allowed entry (otherwise the fixture would check "a refusal on everything").
 */
const { VALUE } = GateHarness;
const reasonOf = (length: number): string => 'r'.repeat(length);

describe('fixture list', () => {
  let repo = '';

  beforeEach(() => {
    repo = GateHarness.repo('secrets-fixtures-');
    GateHarness.write(repo, 'test/env/test.env', `REDIS_PASSWORD=${VALUE}\n`);
  });

  afterEach(() => {
    GateHarness.remove(repo);
  });

  const gateWith = (entries: unknown) => {
    GateHarness.write(repo, GateHarness.FIXTURES_LIST, JSON.stringify(entries));
    GateHarness.git(repo, 'add', '-A');
    return GateHarness.run([], repo);
  };
  const entry = (overrides: Record<string, unknown> = {}) => ({
    file: 'test/env/test.env',
    keys: ['REDIS_PASSWORD'],
    reason: reasonOf(MIN_REASON_LENGTH),
    ...overrides,
  });

  it(`a reason of exactly ${MIN_REASON_LENGTH} characters: the entry is accepted`, () => {
    const result = gateWith([entry()]);
    expect(result.stdout).toContain('fixtures by the list: 1');
    expect(result.status).toBe(0);
  });

  it(`a reason one character shorter: a refusal with the entry number`, () => {
    const result = gateWith([entry({ reason: reasonOf(MIN_REASON_LENGTH - 1) })]);
    expect(result.stderr).toContain(
      `#0 test/env/test.env: the reason is shorter than ${MIN_REASON_LENGTH} characters`,
    );
    expect(result.status).toBe(1);
  });

  it('spaces at the edges do not lengthen the reason', () => {
    const result = gateWith([entry({ reason: `   ${reasonOf(MIN_REASON_LENGTH - 1)}   ` })]);
    expect(result.stderr).toContain('the reason is shorter');
    expect(result.status).toBe(1);
  });

  it('the list is not a list: "could not check", code 2', () => {
    const result = gateWith({ file: 'test/env/test.env' });
    expect(result.stderr).toContain('expected a list of entries');
    expect(result.status).toBe(2);
  });

  it.each([
    ['a string', 'test/env/test.env'],
    ['null', null],
    ['a list', ['test/env/test.env']],
  ])('an entry that is %s: a "the entry is not an object" refusal', (_name, bad) => {
    const result = gateWith([entry(), bad]);
    expect(result.stderr).toContain('#1: the entry is not an object');
    expect(result.status).toBe(1);
  });

  it('an empty list of keys is a refusal', () => {
    const result = gateWith([entry(), entry({ file: 'test/env/other.env', keys: [] })]);
    expect(result.stderr).toContain('#1 test/env/other.env: an empty list of keys');
    expect(result.status).toBe(1);
  });

  it('stale entries are listed in order', () => {
    const result = gateWith([entry({ keys: ['REDIS_PASSWORD', 'Z_TOKEN', 'A_TOKEN'] })]);
    const stale = result.stderr.split('\n').filter((line) => line.includes('the entry is stale'));
    expect(stale).toEqual([
      '  test/env/test.env · A_TOKEN: the file has no such finding; the entry is stale',
      '  test/env/test.env · Z_TOKEN: the file has no such finding; the entry is stale',
    ]);
    expect(result.stderr).toContain(`REFUSED: fixture list ${GateHarness.FIXTURES_LIST}:`);
    expect(result.status).toBe(1);
  });

  describe('service code is exempted only in specs and testing/', () => {
    const cases: Array<[path: string, allowed: boolean]> = [
      ['src/db/harness.spec.ts', true],
      ['src/testing/harness.ts', true],
      ['src/db/harness.ts', false],
      // A spec by the end of the name, not by a substring.
      ['src/db/harness.spec.ts.bak', false],
      // Outside the service code root it is a test file, it is exempted.
      ['test/db/src/harness.ts', true],
    ];

    it.each(cases)('%s is exempted: %s', (path, allowed) => {
      GateHarness.write(repo, path, `const password = '${VALUE}';\n`);
      const result = gateWith([entry(), entry({ file: path, keys: ['password'] })]);
      if (allowed) {
        expect(result.stdout).toContain('fixtures by the list: 2');
        expect(result.status).toBe(0);
      } else {
        expect(result.stderr).toContain(`#1 ${path}: a delivery file or service code`);
        expect(result.status).toBe(1);
      }
    });
  });

  it('the delivery pattern is matched from the START of the path, not anywhere', () => {
    GateHarness.writeConfig(repo, { ...GateHarness.config(1), deliveryPattern: 'deploy/' });
    GateHarness.write(repo, 'test/deploy/x.env', `API_TOKEN=${VALUE}\n`);
    GateHarness.write(repo, 'deploy/x.env', `API_TOKEN=${VALUE}\n`);
    const result = gateWith([
      entry(),
      entry({ file: 'test/deploy/x.env', keys: ['API_TOKEN'] }),
      entry({ file: 'deploy/x.env', keys: ['API_TOKEN'] }),
    ]);
    expect(result.stderr).toContain('#2 deploy/x.env: a delivery file');
    expect(result.stderr).not.toContain('#1 test/deploy/x.env: a delivery file');
    expect(result.status).toBe(1);
  });
});
