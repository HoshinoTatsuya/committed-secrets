import { scanText } from './scan-text';

/**
 * A file name value under a key with a secret word (0.6.1): a report key
 * (`secret_detection: gl-secret-detection-report.json` in CI reports), a path to
 * a key file without `./` (`client_secret: keys/client-secret.json`), a file name in
 * code is a reference to a file, not a literal. Every form has a pair: the same key with
 * a real literal secret is a finding.
 */
const j = (...parts: string[]): string => parts.join('');
/** A random literal: a secret by shape. */
const R = j('Zq8vR2mT7x', 'Lp4Kd9Wn3B');

/** [name, path, text with a secret, finding keys, the same key with a file name]. */
const FORMS: Array<[name: string, path: string, found: string, keys: string[], quiet: string]> = [
  [
    'CI report: a key with the word secret',
    '.gitlab-ci.yml',
    `      secret_detection: ${R}`,
    ['secret_detection'],
    '      secret_detection: gl-secret-detection-report.json',
  ],
  [
    'a path without ./ in YAML',
    'config.yml',
    `client_secret: ${R}`,
    ['client_secret'],
    'client_secret: keys/client-secret.json',
  ],
  ['a file name in .env', '.env.example', `API_KEY=${R}`, ['API_KEY'], 'API_KEY=api-key.txt'],
  [
    'a file name in code',
    'src/report.ts',
    `const secretReport = '${R}';`,
    ['secretReport'],
    "const secretReport = 'reports/secret-scan.sarif';",
  ],
  [
    'a PEM key file in YAML',
    'config.yml',
    `private_key: ${R}`,
    ['private_key'],
    'private_key: tls/server.key',
  ],
  [
    // A literal with a dot inside is not a file name: the extension is not from the list.
    'a literal with a dot is still a finding',
    'config.yml',
    `api_secret: ${R}.${R}`,
    ['api_secret'],
    'api_secret: ${API_SECRET}',
  ],
  [
    // There is an extension, but the word before it is a random literal with digits and
    // case without separators: a secret with ".json" appended stays a secret.
    'a literal with an extension is still a finding',
    'config.yml',
    `api_secret: ${R}.json`,
    ['api_secret'],
    'api_secret: api-secret.json',
  ],
];

const keysOf = (path: string, text: string): string[] =>
  scanText(path, `${text}\n`, new Set()).map(({ key }) => key);

describe('a file name under a secret key (0.6.1)', () => {
  it('the sample did not degenerate: more than five forms', () => {
    expect(FORMS.length).toBeGreaterThan(5);
  });

  it.each(FORMS)('%s: a literal under the same key is a finding', (_name, path, found, keys) => {
    expect(keysOf(path, found)).toEqual(keys);
  });

  it.each(FORMS)('%s: a file name is silent', (_name, path, _found, _keys, quiet) => {
    expect(keysOf(path, quiet)).toEqual([]);
  });
});
