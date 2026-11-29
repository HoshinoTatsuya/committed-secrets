import { GateHarness } from '../testing/gate-harness';
import { BUILT_IN_PLACEHOLDERS, URL_PLACEHOLDERS } from './secret-rules';

/**
 * Placeholders are silent, otherwise the gate makes noise on `changeme` and `<password>`, and it
 * gets turned off. Every built-in placeholder is checked by itself (a mutant
 * that removed one goes red), and next to it is the same value with a tail: a placeholder is
 * a full match, not a prefix.
 */
/** Our own list, not an import of the module: a mutant that removed a placeholder would remove its check too. */
const BUILT_IN = [
  'changeme',
  'placeholder',
  'example',
  'redacted',
  'password',
  'secret',
  'token',
  'undefined',
  'your-token',
  'your-password',
];
const URL_ONLY = ['pass', 'pwd', 'pw', 'user', 'password'];

describe('built-in placeholders', () => {
  let root = '';
  const lines: Array<[line: string, flagged: boolean]> = [];

  beforeAll(() => {
    root = GateHarness.tempDir('secrets-placeholders-');
    for (const placeholder of BUILT_IN) {
      // Shorter than the literal threshold a placeholder is silent even without the list: the URL holds it.
      if ([...placeholder].length >= 8) {
        lines.push([`DB_PASSWORD=${placeholder}`, false]);
        lines.push([`DB_PASSWORD=${placeholder.toUpperCase()}`, false]);
      }
      lines.push([`DATABASE_URL=postgres://app:${placeholder}@db:5432/app`, false]);
      lines.push([`DATABASE_URL=postgres://app:${placeholder}9x@db:5432/app`, true]);
    }
    for (const placeholder of URL_ONLY) {
      lines.push([`REDIS_URL=redis://app:${placeholder}@redis:6379`, false]);
    }
    for (const shape of ['<password>', 'xxx', 'XXXX', '***', '...', '…']) {
      lines.push([`DATABASE_URL=postgres://app:${shape}@db:5432/app`, false]);
    }
    // The placeholder shape is whole: with a tail or a prefix it is a value.
    for (const shape of ['<pw>abc', 'abc<pw>', 'x', 'xx', '*', '**', '.', '..', 'a…']) {
      lines.push([`DATABASE_URL=postgres://app:${shape}@db:5432/app`, true]);
    }
    GateHarness.write(root, 'prod.env', `${lines.map(([line]) => line).join('\n')}\n`);
    GateHarness.writeConfig(root, GateHarness.config(1));
  });

  afterAll(() => {
    GateHarness.remove(root);
  });

  it('the module dictionaries match the ones checked here', () => {
    expect([...BUILT_IN_PLACEHOLDERS].sort()).toEqual([...BUILT_IN].sort());
    expect([...URL_PLACEHOLDERS].sort()).toEqual([...URL_ONLY].sort());
  });

  it('the sample did not degenerate: next to the placeholders there are findings', () => {
    expect(lines.filter(([, flagged]) => flagged).length).toBeGreaterThan(10);
  });

  it('the findings are exactly the lines with a tail, placeholders are silent', () => {
    const result = GateHarness.run([`${root}/prod.env`], root);
    const expected = lines.flatMap(([, flagged], index) => (flagged ? [`prod.env:${index + 1}`] : []));

    expect(GateHarness.flagged(result.stderr, root)).toEqual(expected);
    expect(result.status).toBe(1);
  });
});
