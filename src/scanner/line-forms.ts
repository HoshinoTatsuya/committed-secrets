import { isCredential } from './credential-value';
import type { LineSink } from './line-sink';
import { isSecretKey } from './secret-key';
import { isLiteralSecret, literalParts } from './secret-value';

/**
 * Forms where the secret name and the value are not "key = value":
 *  - a `name`/`value` pair on one line (ECS, `{ name: 'DB_PASSWORD', value: '…' }`,
 *    `<add key="DbPassword" value="…"/>`);
 *  - an XML element `<password>…</password>`, `<entry key="password">…</entry>`;
 *  - a directive separated by a space (`requirepass …` in redis.conf, `user … on >password` ACL);
 *  - `.netrc` (`machine … login … password …`) and `.pgpass` (the fifth field).
 */
export class LineForms {
  private static readonly NAME_VALUE =
    /["']?\b(?:name|key)["']?\s*[:=]\s*(?<q>["'])(?<key>[A-Za-z_][\w.-]*)\k<q>\s*,?\s*["']?value["']?\s*[:=]\s*(?:"(?<dq>[^"\n]*)"|'(?<sq>[^'\n]*)')/gu;

  /** The same pair in reverse order: `{ value: '…', name: 'DB_PASSWORD' }`. */
  private static readonly VALUE_NAME =
    /["']?\bvalue["']?\s*[:=]\s*(?:"(?<dq>[^"\n]*)"|'(?<sq>[^'\n]*)')\s*,?\s*["']?(?:name|key)["']?\s*[:=]\s*(?<q>["'])(?<key>[A-Za-z_][\w.-]*)\k<q>/gu;

  private static readonly XML_ELEMENT =
    /<(?<key>[A-Za-z_][\w.-]*)(?:\s[^<>]*)?>(?<value>[^<>\s]+)<\/\k<key>>/gu;

  private static readonly XML_NAMED =
    /<(?<tag>[A-Za-z_][\w.-]*)\s+(?:name|key)\s*=\s*["'](?<key>[^"'<>]+)["'][^<>]*>(?<value>[^<>\s]+)<\/\k<tag>>/gu;

  private static readonly DIRECTIVE =
    /^\s*(?<key>[A-Za-z_][\w.-]*)\s+(?:"(?<dq>[^"\n]*)"|'(?<sq>[^'\n]*)'|(?<bare>[^\s"'#;]+))\s*;?\s*(?:#.*)?$/u;

  /** Redis ACL: `user <name> on >password ~* +@all`. */
  private static readonly REDIS_ACL = /^\s*user\s+\S+.*?\s>(?<value>\S+)/u;

  private static readonly NETRC = /\b(?<key>password|passwd)\s+(?<value>\S+)/gu;

  public static nameValue(line: string, sink: LineSink, placeholders: ReadonlySet<string>): void {
    if (!line.includes('value')) {
      return;
    }
    for (const pattern of [LineForms.NAME_VALUE, LineForms.VALUE_NAME]) {
      for (const match of line.matchAll(pattern)) {
        const key = match.groups?.key ?? '';
        LineForms.literal(key, match.groups?.dq ?? match.groups?.sq ?? '', sink, placeholders);
      }
    }
  }

  public static xml(line: string, sink: LineSink, placeholders: ReadonlySet<string>): void {
    if (!line.includes('</')) {
      return;
    }
    for (const pattern of [LineForms.XML_ELEMENT, LineForms.XML_NAMED]) {
      for (const match of line.matchAll(pattern)) {
        LineForms.literal(match.groups?.key ?? '', match.groups?.value ?? '', sink, placeholders);
      }
    }
  }

  public static directive(line: string, sink: LineSink, placeholders: ReadonlySet<string>): void {
    const match = LineForms.DIRECTIVE.exec(line);
    if (match !== null) {
      const key = match.groups?.key ?? '';
      LineForms.literal(
        key,
        match.groups?.dq ?? match.groups?.sq ?? match.groups?.bare ?? '',
        sink,
        placeholders,
      );
    }
    const acl = LineForms.REDIS_ACL.exec(line)?.groups?.value;
    if (acl !== undefined && isCredential(acl, placeholders)) {
      sink.literal('user', 'key-literal', acl);
    }
  }

  public static netrc(line: string, sink: LineSink, placeholders: ReadonlySet<string>): void {
    for (const match of line.matchAll(LineForms.NETRC)) {
      const value = match.groups?.value ?? '';
      if (isCredential(value, placeholders)) {
        sink.literal(match.groups?.key ?? '', 'key-literal', value);
      }
    }
  }

  /** `host:port:database:user:password`, `\:` is a colon inside a field. */
  public static pgpass(line: string, sink: LineSink, placeholders: ReadonlySet<string>): void {
    if (line.trimStart().startsWith('#')) {
      return;
    }
    const fields = line.split(/(?<!\\):/u);
    if (fields.length >= 5) {
      const password = fields.slice(4).join(':').replace(/\\(.)/gu, '$1');
      if (isCredential(password, placeholders)) {
        sink.literal('password', 'key-literal', password);
      }
    }
  }

  private static literal(
    key: string,
    value: string,
    sink: LineSink,
    placeholders: ReadonlySet<string>,
  ): void {
    if (!isSecretKey(key)) {
      return;
    }
    for (const part of literalParts(value)) {
      if (isLiteralSecret(part, placeholders)) {
        sink.literal(key, 'key-literal', part);
      }
    }
  }
}
