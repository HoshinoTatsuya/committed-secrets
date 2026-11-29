import { METADATA_LAST_WORDS, SECRET_PAIRS, SECRET_WORDS } from './secret-rules';

/** The words of a key name: split by `_ . -` and camelCase boundaries. */
export function wordsOf(key: string): string[] {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return spaced
    .split(/[\s_.-]+/u)
    .filter((word) => word !== '')
    .map((word) => word.toLowerCase());
}

/**
 * The words name a secret: a dictionary word, a pair of words (`api key`) or a name
 * glued without a separator (`PGPASSWORD`, `accesstoken`, `clientsecret`).
 * `pwd`/`pw` alone are not a secret: the shell `PWD` is the current directory.
 */
export function namesSecret(words: readonly string[]): boolean {
  return (
    words.some(
      (word) =>
        (SECRET_WORDS.has(word) && !(words.length === 1 && (word === 'pwd' || word === 'pw'))) ||
        ['password', 'passwd', 'passphrase', 'secret', 'token'].some(
          (tail) => word.length > tail.length && word.endsWith(tail),
        ),
    ) || words.slice(1).some((word, index) => SECRET_PAIRS.has(`${words[index]} ${word}`))
  );
}

/**
 * The key name names a secret. `auth` only as the last word of an environment variable
 * name (`REDISCLI_AUTH`, `BASIC_AUTH`): in code the word gave
 * noise (`IClientAuth: 'interface'`). `_auth` in `.npmrc` is base64 of a login and a password.
 */
export function isSecretKey(key: string): boolean {
  if (key === '_auth') {
    return true;
  }
  const words = wordsOf(key);
  const last = words.at(-1);
  if (last === undefined || METADATA_LAST_WORDS.has(last)) {
    return false;
  }
  if (last === 'auth' && words.length > 1 && /^[A-Z][A-Z0-9_]*$/u.test(key)) {
    return true;
  }
  return namesSecret(words);
}
