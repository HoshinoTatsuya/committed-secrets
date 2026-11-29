import { AUTH_HEADER_VALUE } from './auth-header-value.constant';
import { codePoints } from './code-points';
import { isCredential } from './credential-value';
import { AUTH_SCHEME_VALUE } from './known-token-shapes.constant';
import type { LineSink } from './line-sink';
import { PEM_PRIVATE } from './secret-rules';
import { isLiteralSecret, literalParts } from './secret-value';

/**
 * A secret in base64: `auth` of Docker `config.json`, `*-data` of kubeconfig, the
 * `Basic` scheme. By entropy base64 cannot be told from a hash, so the value
 * is decoded and judged by the content: a PEM private key or
 * "login:password" with a password that is not a placeholder. The value does not get into the report
 * in any form, neither base64 nor decoded.
 */
export class Base64Credentials {
  private static readonly BASE64 = /^[A-Za-z0-9+/_-]{8,}={0,2}$/u;

  /** base64 of a `-----BEGIN` line: a PEM private key without a key next to it. */
  private static readonly PEM_BASE64 = /\bLS0tLS1CRUdJTi[A-Za-z0-9+/]{16,}={0,2}/gu;

  /** A key whose value is base64 of credentials, not arbitrary data. */
  public static appliesTo(key: string): boolean {
    return key.toLowerCase() === 'auth' || /[-_]data$/iu.test(key) || /[a-z]Data$/u.test(key);
  }

  /** base64 content: a private key, the password from "login:password", or nothing. */
  public static decode(value: string): { readonly pem: true } | { readonly password: string } | null {
    if (!Base64Credentials.BASE64.test(value)) {
      return null;
    }
    const text = Buffer.from(value, 'base64').toString('utf8');
    if (PEM_PRIVATE.test(text)) {
      return { pem: true };
    }
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are a sign of binary data, not text
    if (text.includes('�') || /[\x00-\x08\x0e-\x1f]/u.test(text)) {
      return null;
    }
    const pair = /^([^:\s]{1,256}):(\S+)$/su.exec(text);
    return pair === null ? null : { password: pair[2] as string };
  }

  /** The value of an `auth`/`*-data` key: a finding if there is a key or a password inside. */
  public static judgeKey(
    key: string,
    value: string,
    sink: LineSink,
    placeholders: ReadonlySet<string>,
  ): void {
    const decoded = Base64Credentials.decode(value);
    if (decoded === null) {
      return;
    }
    if ('pem' in decoded) {
      sink.add(key, 'base64-private-key', `${key}: a PEM private key in base64`, value);
    } else if (isCredential(decoded.password, placeholders)) {
      Base64Credentials.reportPair(key, value, decoded.password, sink);
    }
  }

  /**
   * An authorization header value with a scheme. `Basic` is decoded: a placeholder
   * in the password (`user:password`) is not a finding; not "login:password" means it is judged as
   * a literal. Other schemes: the token after the scheme. A scheme outside the list (`ApiKey`,
   * `HMAC`, `SSWS`) and a raw token without a scheme (since 0.6.0): the credentials are judged
   * if they look like a token (letters and digits): one word without digits under the key
   * `authorization` (`required`, `disabled`) is a setting, not a secret.
   */
  public static judgeAuthorization(
    key: string,
    value: string,
    sink: LineSink,
    placeholders: ReadonlySet<string>,
  ): void {
    const scheme = AUTH_SCHEME_VALUE.exec(value);
    const token = scheme?.[1];
    if (token !== undefined && /^basic\s/iu.test(value)) {
      const decoded = Base64Credentials.decode(token);
      if (decoded !== null && 'password' in decoded) {
        if (isCredential(decoded.password, placeholders)) {
          Base64Credentials.reportPair(key, token, decoded.password, sink);
        }
        return;
      }
    }
    if (token !== undefined) {
      for (const part of literalParts(value)) {
        if (isLiteralSecret(part, placeholders)) {
          sink.literal(key, 'key-literal', part);
        }
      }
      return;
    }
    const credential = AUTH_HEADER_VALUE.exec(value)?.groups?.credential;
    if (
      credential !== undefined &&
      !credential.includes('$') &&
      /\d/u.test(credential) &&
      /\p{L}/u.test(credential) &&
      isLiteralSecret(credential, placeholders)
    ) {
      sink.literal(key, 'key-literal', credential);
    }
  }

  /** `LS0tLS1CRUdJTi…` anywhere: base64 of a PEM private key. */
  public static pemShapes(line: string, sink: LineSink): void {
    if (!line.includes('LS0tLS1CRUdJTi')) {
      return;
    }
    for (const match of line.matchAll(Base64Credentials.PEM_BASE64)) {
      const decoded = Base64Credentials.decode(match[0]);
      if (decoded !== null && 'pem' in decoded) {
        sink.add('PEM', 'base64-private-key', 'a PEM private key in base64', match[0]);
      }
    }
  }

  private static reportPair(key: string, encoded: string, password: string, sink: LineSink): void {
    sink.add(
      key,
      'base64-credentials',
      `${key}: base64 "login:password", a password of length ${codePoints(password)}`,
      encoded,
    );
  }
}
