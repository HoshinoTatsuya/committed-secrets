import { codePoints } from './code-points';
import { DATA_FILE_NAME } from './data-file-name.constant';
import { DOCUMENTED_EXAMPLE_SECRETS } from './documented-example-secrets.constant';
import { AUTH_SCHEME_VALUE } from './known-token-shapes.constant';
import { isSecretKey, namesSecret, wordsOf } from './secret-key';
import {
  DESCRIBED,
  DESCRIBED_CAMEL,
  ENV_NAME,
  FILE_PATH,
  MIN_SECRET_LENGTH,
  PLACEHOLDER_SHAPE,
  REFERENCE_PATH,
  SECRET_WORDS,
  SUBST_DEFAULT,
} from './secret-rules';
import { VOLUME_MODE } from './volume-mode.constant';

/**
 * The value literals: the value itself or the default values of substitutions.
 * A substitution without a default value, a command call, a shell variable,
 * a formatting template are an expression, not a literal.
 */
export function literalParts(value: string): string[] {
  if (value.includes('${')) {
    return [...value.matchAll(SUBST_DEFAULT)]
      .map((match) => match[1] ?? '')
      .filter((part) => !part.includes('$'));
  }
  if (
    value.startsWith('$') ||
    value.includes('$(') ||
    value.includes('%s') ||
    // configparser interpolation: `%(DB_PASSWORD)s`.
    value.includes('%(') ||
    value.includes('{}') ||
    value.includes('{{')
  ) {
    return [];
  }
  // `Bearer <token>`: the secret is the token after the scheme (otherwise the space removed the whole value).
  const scheme = AUTH_SCHEME_VALUE.exec(value);
  if (scheme?.[1] !== undefined) {
    return literalParts(scheme[1]);
  }
  return [value];
}

/**
 * A value that cannot be a secret, by SHAPE, not by prefix.
 * An encrypted value (SOPS `ENC[AES256_GCM,data:…]`, Maven `{…}`) is
 * proper storage, not a leak.
 */
export function isPlaceholder(value: string, placeholders: ReadonlySet<string>): boolean {
  if (DOCUMENTED_EXAMPLE_SECRETS.has(value)) {
    return true;
  }
  if (placeholders.has(value.toLowerCase()) || PLACEHOLDER_SHAPE.test(value) || ENV_NAME.test(value)) {
    return true;
  }
  if (/^ENC\[[A-Z0-9_]+,data:[^\]]*\]$/u.test(value) || /^\{[A-Za-z0-9+/]{8,}={0,2}\}$/u.test(value)) {
    return true;
  }
  const last = REFERENCE_PATH.exec(value)?.groups?.last;
  if (last !== undefined && (ENV_NAME.test(last) || isSecretKey(last))) {
    return true;
  }
  // A compose volume "path:path[:mode]" (`./key.json:/run/secrets/key.json:ro`):
  // the value is a path in the container with a mount mode.
  if (FILE_PATH.test(value) || FILE_PATH.test(value.replace(VOLUME_MODE, ''))) {
    return true;
  }
  // A file name or a path without `./` (`gl-secret-detection-report.json` under the key
  // of a CI report, `keys/client-secret.json`): a reference to a file, not a literal.
  if (DATA_FILE_NAME.test(value)) {
    return true;
  }
  // An environment variable name as one word (`PGPASSWORD`): capital letters, the secret word at the end.
  if (/^[A-Z][A-Z0-9]*$/u.test(value) && namesSecret([value.toLowerCase()])) {
    return true;
  }
  // A description in words (`bookmarks-to-saved-secrets`): the secret word in the plural too.
  const described = DESCRIBED.test(value) || DESCRIBED_CAMEL.test(value);
  return (
    described &&
    namesSecret(
      wordsOf(value).map((word) =>
        word.endsWith('s') && SECRET_WORDS.has(word.slice(0, -1)) ? word.slice(0, -1) : word,
      ),
    )
  );
}

export function isLiteralSecret(value: string, placeholders: ReadonlySet<string>): boolean {
  // A space inside means text or an expression, not a secret value.
  if (codePoints(value) < MIN_SECRET_LENGTH || /\s/u.test(value)) {
    return false;
  }
  return !isPlaceholder(value, placeholders);
}
