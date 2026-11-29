import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { scanText } from './scan-text';
import { BUILT_IN_PLACEHOLDERS } from './secret-rules';

/**
 * The 0.5.1 false findings on lines of real code (`fixtures/code-forms/`):
 * synthetic lines of THE SAME SHAPE that occurred in real operation,
 * together with the surroundings that affect parsing (a comment block, a code block
 * in JSDoc, quotes). In 0.5.1 these forms were fixed on simplified likenesses, and
 * the scanner still found the full-shape lines.
 *
 * Every form has pairs "the same position with a real secret is a finding":
 * loosening a rule must not open a hole. The substitution in a pair is checked
 * (the text must change), otherwise the pair would check the original line.
 */
const j = (...parts: string[]): string => parts.join('');
const R = j('Zq8vR2mT7x', 'Lp4Kd9Wn3B');
/** Capital letters without a secret word: a random value of the same shape as a variable name. */
const UPPER = j('QXKZML', 'PTRWVB');
const HEX64 = j('24e45e7f5fe0b41140284afaf0c792a2', 'ad28b6ae095f5bc4f6d29c8b70ceed39');
const PLACEHOLDERS: ReadonlySet<string> = new Set(BUILT_IN_PLACEHOLDERS);

const DIR = join(__dirname, '..', '..', 'fixtures', 'code-forms');
const read = (name: string): string => readFileSync(join(DIR, name), 'utf8');
const flagged = (shown: string, text: string): string[] =>
  scanText(shown, text, PLACEHOLDERS).map(({ line, key }) => `${line}:${key}`);
const lineOf = (text: string, needle: string): number =>
  text.split('\n').findIndex((line) => line.includes(needle)) + 1;

/** [name, fixture, the path in the report (the file class follows the extension)]. */
const QUIET: Array<[name: string, fixture: string, shown: string]> = [
  ['a URL with an ellipsis password in a comment', 'url-userinfo-comment.ts', 'src/url/display.ts'],
  [
    'a constant with SECRET, the value is words joined by hyphens',
    'migration-key.constant.ts',
    'src/a/key.constant.ts',
  ],
  ['an SQL join with a quoted column', 'grouped-query.repository.ts', 'src/a/query.repository.ts'],
  ['64 hex in a code block after a JSDoc @example', 'client-factory.ts', 'src/a/client.factory.ts'],
  ['the key is an environment variable name', 'payload-env.constant.ts', 'src/a/payload-env.constant.ts'],
  [
    'connection keys in "name: name" pairs',
    'database-key-pairs.constant.ts',
    'src/a/database-key.constant.ts',
  ],
  [
    'an environment variable name as one word',
    'env-name-single-word.constant.ts',
    'src/a/pg-env.constant.ts',
  ],
  [
    'spec: a migration key, the value is words joined by hyphens',
    'backfill.real-pg.spec.ts',
    'src/a/b.real-pg.spec.ts',
  ],
];

/** [name, fixture, path, what to replace, with what, the finding line marker, the finding key]. */
const FOUND: Array<[name: string, fixture: string, shown: string, from: string, to: string, key: string]> = [
  [
    'a real password in the same comment',
    'url-userinfo-comment.ts',
    'src/url/display.ts',
    'user:xn--...@',
    `user:${R}@`,
    'url',
  ],
  [
    'an ellipsis password in CODE',
    'url-userinfo-comment.ts',
    'src/url/display.ts',
    '    // "https://user:xn--...@xn--...", in the scheme and so on), the replacement lands in the wrong place and',
    '    const sample = "https://user:xn--...@xn--...";',
    'url',
  ],
  [
    'a random tail instead of words',
    'migration-key.constant.ts',
    'src/a/key.constant.ts',
    "'bookmarks-to-saved-secrets'",
    `'bookmarks-to-saved-${R}'`,
    'TEAM_SECRET_BOOKMARKS_MIGRATION_KEY',
  ],
  [
    'a passphrase of words without a secret word',
    'migration-key.constant.ts',
    'src/a/key.constant.ts',
    "'bookmarks-to-saved-secrets'",
    "'correct-horse-battery-staple'",
    'TEAM_SECRET_BOOKMARKS_MIGRATION_KEY',
  ],
  [
    'a literal instead of a column',
    'grouped-query.repository.ts',
    'src/a/query.repository.ts',
    'secret_state.secret_id = "vault_entries"."secret_digest"',
    `secret_state.secret_id = "${R}"`,
    'secret_state.secret_id',
  ],
  [
    'a literal before a quoted column',
    'grouped-query.repository.ts',
    'src/a/query.repository.ts',
    'secret_state.secret_id = "vault_entries"."secret_digest"',
    `secret_state.secret_id = "${R}"."secret_digest"`,
    'secret_state.secret_id',
  ],
  [
    'a literal as a word with a method call, not a column',
    'grouped-query.repository.ts',
    'src/a/query.repository.ts',
    'secret_state.secret_id = "vault_entries"."secret_digest"',
    'secret_state.secret_id = "hunterpasswordstaple".trim()',
    'secret_state.secret_id',
  ],
  [
    '65 hex in the same @example block',
    'client-factory.ts',
    'src/a/client.factory.ts',
    `secretId: '${HEX64}'`,
    `secretId: '${HEX64}0'`,
    'secretId',
  ],
  [
    'a random value in the same @example block',
    'client-factory.ts',
    'src/a/client.factory.ts',
    `secretId: '${HEX64}'`,
    `secretId: '${R}'`,
    'secretId',
  ],
  [
    'a hash in the same JSDoc BEFORE @example',
    'client-factory.ts',
    'src/a/client.factory.ts',
    '   * listing filters.',
    `   * secretId: '${HEX64}'`,
    'secretId',
  ],
  [
    'a hash in the next JSDoc without @example',
    'client-factory.ts',
    'src/a/client.factory.ts',
    '  ): Promise<IListHostsBySecretOutput | ClientError>;',
    `  ): Promise<IListHostsBySecretOutput | ClientError>;\n\n  /**\n   * secretId: '${HEX64}'\n   */`,
    'secretId',
  ],
  [
    'a hash in a comment right after the end of a JSDoc with @example',
    'client-factory.ts',
    'src/a/client.factory.ts',
    '   */\n  public abstract listHostsBySecret(',
    `   */\n  /**\n   * secretId: '${HEX64}'\n   */\n  public abstract listHostsBySecret(`,
    'secretId',
  ],
  [
    'a hash under the next tag after @example',
    'client-factory.ts',
    'src/a/client.factory.ts',
    '   */\n  public abstract listHostsBySecret(',
    `   * @see secretId: '${HEX64}'\n   */\n  public abstract listHostsBySecret(`,
    'secretId',
  ],
  [
    'a hash in `//` after `// @example`: the tag acts only on its own line',
    'url-userinfo-comment.ts',
    'src/url/display.ts',
    [
      '    // If the conversion changed nothing, return the original string without extra allocations',
      '    if (unicodeHost === asciiHost) {',
      '      return url;',
      '    }',
      '',
      '    // Assemble the URL from parts, replacing ONLY the host.',
    ].join('\n'),
    [
      '    // @example toDisplayUrl(url)',
      '    if (unicodeHost === asciiHost) {',
      '      return url;',
      '    }',
      '',
      `    // secretId: '${HEX64}'`,
    ].join('\n'),
    'secretId',
  ],
  [
    // A line without `*` inside JSDoc is not a comment for the scanner: the section closes (could not determine means a finding).
    'a hash after a line without `*` in the @example section',
    'client-factory.ts',
    'src/a/client.factory.ts',
    `   *   size: 20,\n   *   secretId: '${HEX64}',`,
    `     size: 20,\n   *   secretId: '${HEX64}',`,
    'secretId',
  ],
  [
    'a literal instead of a variable name',
    'payload-env.constant.ts',
    'src/a/payload-env.constant.ts',
    "    REDIS_PASSWORD: 'REDIS_PASSWORD',",
    `    REDIS_PASSWORD: '${R}',`,
    'REDIS_PASSWORD',
  ],
  [
    'a literal instead of a password key name',
    'database-key-pairs.constant.ts',
    'src/a/database-key.constant.ts',
    "  PASSWORD: 'PASSWORD',",
    `  PASSWORD: '${R}',`,
    'PASSWORD',
  ],
  [
    'capital letters without a secret word',
    'env-name-single-word.constant.ts',
    'src/a/pg-env.constant.ts',
    "  PGPASSWORD: 'PGPASSWORD',",
    `  PGPASSWORD: '${UPPER}',`,
    'PGPASSWORD',
  ],
  [
    'the secret word is not the last one',
    'env-name-single-word.constant.ts',
    'src/a/pg-env.constant.ts',
    "  password: 'PGPASSWORD',",
    `  password: 'PGPASSWORD${UPPER}',`,
    'password',
  ],
  [
    'a random tail in a spec',
    'backfill.real-pg.spec.ts',
    'src/a/b.real-pg.spec.ts',
    "'bookmarks-to-saved-secrets'",
    `'bookmarks-to-saved-${R}'`,
    'SECRET_BOOKMARKS_KEY',
  ],
];

describe('real code lines', () => {
  it('the sample did not degenerate: every fixture is read and not empty', () => {
    expect(QUIET.length).toBe(8);
    for (const [, fixture] of QUIET) {
      expect(read(fixture).split('\n').length).toBeGreaterThan(1);
    }
  });

  it.each(QUIET)('%s: silent', (_name, fixture, shown) => {
    expect(flagged(shown, read(fixture))).toEqual([]);
  });

  it.each(FOUND)('%s: a finding', (_name, fixture, shown, from, to, key) => {
    const text = read(fixture);
    expect(text.split(from).length).toBe(2);
    const changed = text.replace(from, to);
    expect(changed).not.toBe(text);
    const marker = to.split('\n').find((line) => line.includes(key) || line.includes('://')) ?? to;
    expect(flagged(shown, changed)).toEqual([`${lineOf(changed, marker)}:${key}`]);
  });
});
