/**
 * The recognition rules are the same as in the former Python implementation, ported
 * one to one and checked against the corpus (see README). Python `\w` is Unicode:
 * here it is `[\p{L}\p{N}\p{M}_]` with the `u` flag.
 */
const W = String.raw`\p{L}\p{N}\p{M}_`;

/** Shorter is not caught: `true`, `secret`, `none` and short setting keys would give noise. */
export const MIN_SECRET_LENGTH = 8;

export const SECRET_WORDS: ReadonlySet<string> = new Set([
  'password',
  'passwd',
  'pass',
  'passphrase',
  'secret',
  'token',
  'credential',
  'credentials',
  'apikey',
  'privatekey',
  // Since 0.5.0: password abbreviations (as one word, `PWD` of the shell is not a secret, see isSecretKey)
  // and Redis directives glued from words.
  'pwd',
  'pw',
  'requirepass',
  'masterauth',
]);
export const SECRET_PAIRS: ReadonlySet<string> = new Set([
  'api key',
  'access key',
  'private key',
  'auth key',
  // Since 0.5.0: encryption and signing keys (`ENCRYPTION_KEY`, `SIGNING_KEY`, `RAILS_MASTER_KEY`).
  'encryption key',
  'signing key',
  'master key',
  'hmac key',
  'jwt key',
  'session key',
  'cipher key',
  'crypto key',
  'license key',
  'app key',
  'account key',
  'shared key',
  'deploy key',
  'aes key',
]);

/** The last key word at which the value is a description of a secret, not the secret itself. A closed list. */
export const METADATA_LAST_WORDS: ReadonlySet<string> = new Set([
  'name',
  'names',
  'ref',
  'file',
  'path',
  'dir',
  'env',
  'var',
  'header',
  'field',
  'length',
  'ttl',
  'ms',
  'sec',
  'url',
  'type',
  'kind',
  'mode',
  'policy',
  'prefix',
  'count',
  'tests',
  'enabled',
  'required',
  'pattern',
  // `--password-stdin`, `PASSWORD_STDIN`: a way of passing, not a value.
  'stdin',
]);

/** Placeholders are a FULL match, case-insensitive. Project placeholders are `extraPlaceholders`. */
export const BUILT_IN_PLACEHOLDERS: readonly string[] = [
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
export const URL_PLACEHOLDERS: ReadonlySet<string> = new Set(['pass', 'pwd', 'pw', 'user', 'password']);
export const PLACEHOLDER_SHAPE = /^(<[^<>]+>|x{3,}|\*{3,}|\.{3,}|…)$/iu;
export const REFERENCE_PATH = new RegExp(
  String.raw`^[${W}$]*(?:\.[${W}$]+)*\.(?<last>[A-Za-z_][${W}]*)$`,
  'u',
);
export const FILE_PATH = new RegExp(String.raw`^(?:/[${W}.-]+/|\./|\.\./|~/)[${W}./-]*$`, 'u');
/** A description in words separated by `-`/`_`, a version suffix is allowed (`team-secret-bookmarks-v1`). */
export const DESCRIBED = /^[a-z]+(?:[-_][a-z]+)+(?:[-_]v\d+)?$/u;
export const DESCRIBED_CAMEL = /^[a-z]+(?:[A-Z][a-z]+)+$/u;
export const ENV_NAME = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/u;

/** A key is not a continuation of a word and not a name inside a substitution (`${TOKEN:?…}`, `$TOKEN`, `env.TOKEN`). */
const KEY = String.raw`(?<![${W}\${.-])(?<key>[A-Za-z_][A-Za-z0-9_.-]*)`;
/** Code: the value is a string literal, the key may be quoted (JSON). */
/** A backtick: in `u` mode it cannot be escaped in a regex. */
const BT = '`';
export const CODE_ASSIGN = new RegExp(
  // Since 0.3.0 and with a type annotation: `apiKey: string = '…'`, `password: str = "…"`.
  // Since 0.6.0 a quote escaped with a backslash (`"a\"b"`) is part of the value, not its end.
  String.raw`(?<kq>["'${BT}]?)${KEY}\k<kq>\s*(?::\s*[A-Za-z_][\w.<>\[\]|, ]*?\s*=|:=|=>|:|=)\s*(?:"(?<dq>(?:[^"\\\n]|\\.)*)"|'(?<sq>(?:[^'\\\n]|\\.)*)'|${BT}(?<bq>(?:[^${BT}\\\n]|\\.)*)${BT})`,
  'gu',
);
/**
 * Configuration: the same plus an unquoted value up to a space or `,`; `#` ends
 * the value only at the start of a word (`KEY=abc#123` in .env and YAML is the value
 * `abc#123`, a comment starts with ` #`). In double quotes `\"` is part of the
 * value, in single YAML quotes `''`. A YAML
 * core tag (`!!str`) is not a value; a local tag (`!Ref` CloudFormation) is
 * an expression, it stays a value and is silent. A SOPS value `ENC[…]` is taken whole, with
 * commas.
 */
export const CONFIG_ASSIGN = new RegExp(
  String.raw`(?<kq>["']?)${KEY}\k<kq>\s*(?::|=)[ \t]*(?:!![A-Za-z]+[ \t]+)?(?:(?<enc>ENC\[[^\]\n]*\])|"(?<dq>(?:[^"\\\n]|\\.)*)"|'(?<sq>(?:[^'\n]|'')*)'|(?<bare>[^\s"'#,;][^\s"',;]*))`,
  'gu',
);
export const URL_PASSWORD = new RegExp(
  String.raw`\b[a-z][a-z0-9+.-]*://[^\s:/@'"${BT}]*:(?<val>[^\s/@'"${BT}]+)@`,
  'giu',
);
export const PEM_PRIVATE = /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/u;
/** The default value of a substitution: `${VAR:-x}`, `${VAR-x}`, `${VAR:=x}`. */
export const SUBST_DEFAULT = /\$\{[A-Za-z_][A-Za-z0-9_]*:?[-=]([^}]*)\}/gu;

export const CONFIG_SUFFIXES: readonly string[] = [
  '.env',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.conf',
  '.cfg',
  '.properties',
  '.sh',
  '.npmrc',
];
