/** Finding rules: identifier → short description (SARIF `rules`, GitLab `identifiers`). */
export const RULE_CATALOG: Readonly<Record<string, string>> = Object.freeze({
  'key-literal': 'A literal under a key that names a secret',
  'fallback-literal': 'A default literal under a secret key or variable',
  'command-flag': 'A secret in a command line flag or assignment',
  'url-password': 'A password in a URL',
  'private-key': 'A PEM or PGP private key',
  'base64-private-key': 'A PEM private key in base64',
  'base64-credentials': 'A login and a password in base64',
});
