/**
 * A command flag rule. Value modes:
 *  - `password`: a password of any length (`redis-cli -a abc`);
 *  - `userpass`: "login:password" (`curl -u`), the secret is the password;
 *  - `header`: an HTTP header (`curl -H "Authorization: Bearer …"`);
 *  - `opensslpass`: OpenSSL `pass:…` (`env:`/`file:` are not a literal);
 *  - `secret`: a literal from the length threshold (long flags of any command).
 */
export interface FlagRule {
  readonly mode: 'password' | 'userpass' | 'header' | 'opensslpass' | 'secret';
  /** The value is the next word (`-a pass`). */
  readonly separate: boolean;
  /** The value is glued (`-ppass`, `-uuser:pass`). */
  readonly glued: boolean;
  /** The separator of login and password for `userpass`. */
  readonly separator?: string;
}
