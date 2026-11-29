import { AUTH_HEADER_VALUE } from './auth-header-value.constant';
import { Base64Credentials } from './base64-credentials';
import { CodeFallbacks } from './code-fallbacks';
import { codePoints } from './code-points';
import { CommandRules } from './command-rules';
import { isCredential } from './credential-value';
import { DOCUMENTED_EXAMPLE_SECRETS } from './documented-example-secrets.constant';
import type { FileKind } from './file-kind.type';
import { FileKinds } from './file-kinds';
import type { Finding } from './finding.type';
import { KNOWN_TOKEN_SHAPES, PGP_PRIVATE } from './known-token-shapes.constant';
import { LineForms } from './line-forms';
import { LineSink } from './line-sink';
import { MARKDOWN_CODE_LANGUAGES } from './markdown-code-languages.constant';
import { isSecretKey, wordsOf } from './secret-key';
import { CODE_ASSIGN, CONFIG_ASSIGN, PEM_PRIVATE, URL_PASSWORD } from './secret-rules';
import { isLiteralSecret, literalParts } from './secret-value';
import type { ShellToken } from './shell-token.type';
import { ShellWords } from './shell-words';

/**
 * A text scanner for one file. Line by line, but with a STRUCTURE that
 * carries across lines: a Markdown code block, a YAML `|` block, a YAML list
 * (command arguments line by line), a `name:`/`value:` pair (Kubernetes env),
 * SealedSecret `encryptedData` (encrypted, not a finding).
 */
export class TextScanner {
  /** The finding key of "a password in a URL" in the fixture list. */
  public static readonly URL_FINDING_KEY = 'url';

  /** A line break: the same separators as Python `str.splitlines()`, so line numbers match. */
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the same line separators as Python splitlines (\x1c–\x1e, \x85)
  private static readonly LINE_BREAK = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/u;

  /** A Markdown code block boundary and the block language (`​```ts`, `~~~ yaml`). */
  private static readonly FENCE = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/u;

  private static readonly BLOCK_INDICATOR = /^[|>][+-]?\d?$/u;

  /** A comment line of code or configuration. */
  private static readonly COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*|#|--|<!--)/u;

  /**
   * An SQL column (`secrets.id`) as the value of a qualified key
   * (`secret_state.secret_id = secrets.id`) is a comparison of columns, not a secret.
   */
  private static readonly COLUMN_REFERENCE = /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/u;

  /** A hash (MD5, SHA-1, SHA-256) is a value kind in documentation `@example`. */
  private static readonly HEX_DIGEST = /^(?:[0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64})$/iu;

  /**
   * A URL password in an example comment that itself says "placeholder":
   * `postgres://user:secret@host`. In code the same URL is a finding.
   */
  private static readonly EXAMPLE_PASSWORD =
    /^(?:my|your|db|app|user)?(?:pass|passw(?:or)?d|pwd|secret|s3cret|changeme|example|test)\d{0,3}$/iu;

  /** A URL password cut off with an ellipsis (`user:xn--...@host`) is an omission in an example, not a value. */
  private static readonly ELIDED = /(?:\.{3}|…)$/u;

  /**
   * A quoted SQL identifier followed by a column: `"table"."column"`
   * or `"table".column` (not a method call `"…".trim()`). The value is a reference to
   * a column, not a string literal.
   */
  private static readonly SQL_IDENTIFIER = /^[a-z_][a-z0-9_]*$/u;

  private static readonly SQL_COLUMN_AFTER = /^\.(?:"[a-z_][a-z0-9_]*"|[a-z_][a-z0-9_]*(?![\w$(]))/u;

  /** A JSDoc tag at the start of a comment line: `* @example`, `/** @returns`. */
  private static readonly DOC_TAG = /^\s*(?:\/\*\*?|\*)\s*@([A-Za-z]+)/u;

  private readonly kind: FileKind;

  private readonly findings: Finding[] = [];

  private lines: string[] = [];

  private fence: string | null = null;

  /**
   * A Markdown code block in a programming language (`​```ts`, `​```python`): lines
   * are judged as code, not as configuration. Previously any block was YAML: a default
   * literal in code (`?? '…'`) was not searched for, and a type annotation under a secret
   * key (`apiKey: CustomToken`) was a finding.
   */
  private codeFence = false;

  /**
   * `value:` above `name:` in an env item (`- value: …` / `  name: DB_PASSWORD`):
   * the value waits for a name in the same column.
   */
  private pendingValue: { value: string; column: number; line: number } | null = null;

  /** A code key without a value on the line (`const dbPassword =`): the literal is on the next one. */
  private pendingCodeKey: string | null = null;

  /** A YAML `key: |` block: the key, the key indentation, the value lines. */
  private block: { key: string; indent: number; values: Array<{ line: number; text: string }> } | null = null;

  /** The `encryptedData:` indentation: everything deeper is encrypted. */
  private encryptedIndent: number | null = null;

  /** `- name: DB_PASSWORD`: wait for `value:` in the same column. */
  private pendingName: { key: string; column: number } | null = null;

  /** A YAML list (`command:` line by line) as the words of one command. */
  private list: { indent: number; tokens: ShellToken[] } | null = null;

  /**
   * The line is in the `@example` section of a comment: from the tag to the next tag
   * or the end of the comment. A call example comes as a code block a few
   * lines after the tag, not on the tag line itself.
   */
  private example = false;

  public constructor(
    private readonly shown: string,
    private readonly placeholders: ReadonlySet<string>,
  ) {
    this.kind = FileKinds.of(shown);
  }

  public scan(text: string): Finding[] {
    this.lines = text.split(TextScanner.LINE_BREAK);
    this.lines.forEach((line, index) => {
      this.scanLine(line, index);
    });
    this.closeBlock();
    return this.findings;
  }

  private scanLine(line: string, index: number): void {
    const sink = new LineSink(this.shown, index + 1);
    if (this.kind.markdown && this.toggleFence(line)) {
      return;
    }
    const fenced = this.kind.markdown && this.fence !== null;
    const config = this.kind.config || (fenced && !this.codeFence);
    const structured = this.kind.yaml || (fenced && !this.codeFence);
    this.trackExample(line);
    if (!structured || this.structure(line, index, sink)) {
      // In Markdown prose "Password:" and the quoted string below are text, not an assignment.
      if (!config && (!this.kind.markdown || this.codeFence)) {
        this.continuedLiteral(line, sink);
      }
      this.keyValues(line, config, structured, sink);
      if (!config) {
        CodeFallbacks.scan(line, sink, this.placeholders);
      }
      LineForms.nameValue(line, sink, this.placeholders);
      LineForms.xml(line, sink, this.placeholders);
      this.commands(line, config, sink);
      if (this.kind.directives) {
        LineForms.directive(line, sink, this.placeholders);
      }
      if (this.kind.netrc) {
        LineForms.netrc(line, sink, this.placeholders);
      }
      if (this.kind.pgpass) {
        LineForms.pgpass(line, sink, this.placeholders);
      }
    }
    this.shapes(line, index, sink);
    this.findings.push(...sink.findings);
    // The end of a comment also closes the `@example` section.
    if (line.includes('*/')) {
      this.example = false;
    }
  }

  /** The `@example` section: opened by the `@example` tag, closed by another tag, a line outside the comment, the end of the comment. */
  private trackExample(line: string): void {
    if (!this.isComment(line)) {
      this.example = false;
      return;
    }
    const tag = TextScanner.DOC_TAG.exec(line)?.[1];
    if (tag !== undefined) {
      this.example = tag === 'example';
    }
  }

  /** A Markdown code block boundary: ``` or ~~~, closed by the same character, no shorter than the opening one. */
  private toggleFence(line: string): boolean {
    const fence = TextScanner.FENCE.exec(line);
    const marker = fence?.[1];
    if (marker === undefined) {
      return false;
    }
    if (this.fence === null) {
      this.fence = marker;
      this.codeFence = MARKDOWN_CODE_LANGUAGES.has((fence?.[2] ?? '').toLowerCase());
      this.pendingCodeKey = null;
      return true;
    }
    if (marker[0] === this.fence[0] && marker.length >= this.fence.length && line.trim() === marker) {
      this.fence = null;
      this.codeFence = false;
      this.pendingCodeKey = null;
      return true;
    }
    return false;
  }

  /**
   * YAML structure across lines. `false` means the line belongs entirely to the
   * structure (a block continuation, an encrypted value): the
   * "key–value" rules do not apply to it, the token forms do.
   */
  private structure(line: string, index: number, sink: LineSink): boolean {
    const trimmed = line.trim();
    const blank = trimmed === '';
    const indent = line.length - line.trimStart().length;
    if (this.block !== null) {
      if (blank || indent > this.block.indent) {
        if (!blank) {
          this.block.values.push({ line: index, text: trimmed });
        }
        return false;
      }
      this.closeBlock();
    }
    if (this.encryptedIndent !== null) {
      if (blank || indent > this.encryptedIndent) {
        return false;
      }
      this.encryptedIndent = null;
    }
    if (/^encryptedData:\s*(?:#.*)?$/u.test(trimmed)) {
      this.encryptedIndent = indent;
      return false;
    }
    if (this.pendingName !== null && !blank) {
      const value = /^(\s*)value:\s*(.*)$/u.exec(line);
      if (value !== null && (value[1] as string).length === this.pendingName.column) {
        const scalar = TextScanner.scalar(value[2] as string);
        if (TextScanner.BLOCK_INDICATOR.test(scalar)) {
          // `value: |` is a value as a block on the next lines, not the string "|".
          if (isSecretKey(this.pendingName.key)) {
            this.block = { key: this.pendingName.key, indent, values: [] };
          }
        } else if (isSecretKey(this.pendingName.key)) {
          // Only a secret name: `- name: IMAGE_TAG` / `value: a1b2c3d4…` is not a secret
          // (previously any value of 8 characters or more under any name was a finding).
          this.judgeLiteral(this.pendingName.key, scalar, sink);
        }
      }
      if (indent <= this.pendingName.column) {
        this.pendingName = null;
      }
    }
    // A list item starts anew: a value without a name no longer belongs to it.
    if (this.pendingValue !== null && !blank && indent < this.pendingValue.column && !/^\s*-\s/u.test(line)) {
      this.pendingValue = null;
    }
    const name = /^(\s*(?:-\s+)?)name:\s*["']?([A-Za-z_][\w.-]*)["']?\s*(?:#.*)?$/u.exec(line);
    if (name !== null) {
      const column = (name[1] as string).length;
      const key = name[2] as string;
      if (this.pendingValue !== null && this.pendingValue.column === column) {
        // The value was above the name: the finding is on the value line; the pair is closed in any case.
        if (isSecretKey(key)) {
          const valueSink = new LineSink(this.shown, this.pendingValue.line + 1);
          this.judgeLiteral(key, this.pendingValue.value, valueSink);
          this.findings.push(...valueSink.findings);
        }
        this.pendingValue = null;
      } else {
        this.pendingName = { key, column };
      }
    } else {
      const valueFirst = /^(\s*-\s+)value:\s*(.*)$/u.exec(line);
      if (valueFirst !== null) {
        this.pendingValue = {
          value: TextScanner.scalar(valueFirst[2] as string),
          column: (valueFirst[1] as string).length,
          line: index,
        };
      }
    }
    this.listItem(line, sink, blank);
    return true;
  }

  /** A YAML list item is a word of a command; the list is one command. */
  private listItem(line: string, sink: LineSink, blank: boolean): void {
    const item = /^(\s*)-\s+(.*)$/u.exec(line);
    const value = item?.[2]?.trim() ?? '';
    // A mapping (`- name: x`) or a nested collection is not a command word.
    if (item === null || /^[[{]/u.test(value) || /^[^'"\s]*:(?:\s|$)/u.test(value)) {
      if (!blank) {
        this.list = null;
      }
      return;
    }
    const indent = (item[1] as string).length;
    const token = TextScanner.scalarToken(value);
    if (this.list?.indent === indent) {
      this.list.tokens.push(token);
    } else {
      this.list = { indent, tokens: [token] };
    }
    CommandRules.evaluate(this.list.tokens, sink, this.placeholders, this.list.tokens.length - 1);
    // `- "redis-cli -a … ping"` after `- sh` / `- -c`: a quoted item is the command itself, as in
    // the exec form. Without quotes the whole line has already been parsed by `commands` (a CI script `- docker build …`).
    if (token.literal && /^(["']).*\1$/u.test(value) && /\s/u.test(token.text)) {
      for (const segment of ShellWords.segments(token.text)) {
        CommandRules.evaluate(segment, sink, this.placeholders);
      }
    }
  }

  /** A comment of code or configuration; in Markdown `#` and `*` are markup, not a comment. */
  private isComment(line: string): boolean {
    return !this.kind.markdown && TextScanner.COMMENT_LINE.test(line);
  }

  private closeBlock(): void {
    const block = this.block;
    this.block = null;
    // A value in a block is one line; a multi-line block is text, not a secret value.
    if (block?.values.length === 1) {
      const [only] = block.values as [{ line: number; text: string }];
      const sink = new LineSink(this.shown, only.line + 1);
      this.judgeLiteral(block.key, only.text, sink);
      this.findings.push(...sink.findings);
    }
  }

  private keyValues(line: string, config: boolean, structured: boolean, sink: LineSink): void {
    const pattern = config ? CONFIG_ASSIGN : CODE_ASSIGN;
    for (const match of line.matchAll(pattern)) {
      const key = match.groups?.key ?? '';
      const groups = match.groups ?? {};
      let value = TextScanner.unescape(groups, config);
      // An authorization header without quotes in configuration runs to the end of the line: the scheme and the token separated by a space.
      if (config && groups.bare !== undefined && /authorization/iu.test(key)) {
        const start = (match.index ?? 0) + match[0].length - groups.bare.length;
        // The scheme and one word after it; the tail of prose (`<key>).` in a comment) is not part of the value.
        value = (/^\S+(?:[ \t]+\S+)?/u.exec(line.slice(start))?.[0] ?? '').replace(/[).,;:]+$/u, '');
      }
      // A ternary operator (`flag ? 'token' : 'modifier'`) is not a key–value pair.
      if (line.slice(0, match.index).trimEnd().endsWith('?')) {
        continue;
      }
      if (key.includes('.') && groups.bare !== undefined && TextScanner.COLUMN_REFERENCE.test(value)) {
        continue;
      }
      // `= "table"."column"` is a quoted SQL column, not a string.
      if (
        (groups.dq !== undefined || groups.sq !== undefined) &&
        TextScanner.SQL_IDENTIFIER.test(value) &&
        TextScanner.SQL_COLUMN_AFTER.test(line.slice((match.index ?? 0) + match[0].length))
      ) {
        continue;
      }
      // A hash in the `@example` section of documentation (`@example secretId: 'e3b0c442…'` or in
      // a code block a few lines after the tag) is an example of a value kind.
      if (
        this.isComment(line) &&
        (line.includes('@example') || this.example) &&
        TextScanner.HEX_DIGEST.test(value)
      ) {
        continue;
      }
      if (config && structured && groups.bare !== undefined && TextScanner.BLOCK_INDICATOR.test(value)) {
        if (isSecretKey(key)) {
          this.block = { key, indent: line.length - line.trimStart().length, values: [] };
        }
        continue;
      }
      // An authorization header is a secret only by the SHAPE of the value (`Bearer <token>`):
      // the word "auth" in a key name by itself gave noise (`IClientAuth: 'interface'`).
      if (
        /authorization/iu.test(key) &&
        wordsOf(key).includes('authorization') &&
        AUTH_HEADER_VALUE.test(value)
      ) {
        Base64Credentials.judgeAuthorization(key, value, sink, this.placeholders);
      } else if (key === '_auth' && Base64Credentials.decode(value) !== null) {
        // `_auth` in .npmrc is base64 "login:password": judged by the content, like `auth`
        // (the placeholder `user:password` is not a finding); not base64 means judged as a literal below.
        Base64Credentials.judgeKey(key, value, sink, this.placeholders);
      } else if (isSecretKey(key)) {
        this.judgeLiteral(key, value, sink);
      } else if (Base64Credentials.appliesTo(key)) {
        Base64Credentials.judgeKey(key, value, sink, this.placeholders);
      }
    }
  }

  /**
   * A literal on the line after the key (`const dbPassword =` / `password:` and on a new
   * line `"…",`, a formatter line break). A key without a value is remembered, the literal
   * is judged on the next non-empty line if the line is only that literal.
   */
  private continuedLiteral(line: string, sink: LineSink): void {
    const trimmed = line.trim();
    if (this.pendingCodeKey !== null && trimmed !== '') {
      const key = this.pendingCodeKey;
      this.pendingCodeKey = null;
      const literal = /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\$]|\\.)*)`)\s*[,;)]?\s*$/u.exec(
        trimmed,
      );
      if (literal !== null) {
        this.judgeLiteral(
          key,
          (literal[1] ?? literal[2] ?? literal[3] ?? '').replace(/\\(["'`\\])/gu, '$1'),
          sink,
        );
        return;
      }
    }
    const opened =
      /(?:^|[\s{,(])["']?([A-Za-z_][\w]*)["']?\s*(?::\s*[A-Za-z_][\w.<>[\]|, ]*?\s*=|:=|=>|:|=)\s*\(?\s*$/u.exec(
        line,
      );
    if (opened !== null && isSecretKey(opened[1] as string) && !this.isComment(line)) {
      this.pendingCodeKey = opened[1] as string;
    }
  }

  /** A group value: an escaped quote is part of the value (`\"` in code and in "\"…\"", `''` in '…' YAML). */
  private static unescape(groups: Record<string, string | undefined>, config: boolean): string {
    if (groups.sq !== undefined) {
      return config ? groups.sq.replace(/''/gu, "'") : groups.sq.replace(/\\(["'`\\])/gu, '$1');
    }
    const quoted = groups.dq ?? groups.bq;
    if (quoted !== undefined) {
      return quoted.replace(/\\(["'`\\])/gu, '$1');
    }
    return groups.enc ?? groups.bare ?? '';
  }

  private judgeLiteral(key: string, value: string, sink: LineSink): void {
    for (const part of literalParts(value)) {
      if (isLiteralSecret(part, this.placeholders)) {
        sink.literal(key, 'key-literal', part);
      }
    }
  }

  /**
   * A command line: in configuration the whole line, in Markdown prose
   * inline code, in code the content of string literals with a space
   * (`execSync('curl -u …')`); everywhere arrays (the exec form).
   */
  private commands(line: string, config: boolean, sink: LineSink): void {
    const sources: string[] = [];
    if (config) {
      sources.push(line);
    } else if (this.kind.markdown) {
      // In prose a command is only in inline code (`redis-cli -a …`): a pair without
      // quotes in the text is prose, as before.
      for (const span of line.matchAll(/`([^`\n]+)`/gu)) {
        sources.push(span[1] ?? '');
      }
    } else if (/['"`]/u.test(line)) {
      for (const literal of line.matchAll(
        /"([^"\n]*\s[^"\n]*)"|'([^'\n]*\s[^'\n]*)'|`([^`\n]*\s[^`\n]*)`/gu,
      )) {
        sources.push(literal[1] ?? literal[2] ?? literal[3] ?? '');
      }
    }
    for (const source of sources) {
      if (/[-=]|\bset\b/u.test(source)) {
        for (const segment of ShellWords.segments(source)) {
          CommandRules.evaluate(segment, sink, this.placeholders);
        }
      }
    }
    if (line.includes('[')) {
      for (const array of ShellWords.arrays(line, config)) {
        CommandRules.evaluate(array, sink, this.placeholders);
        // `["sh", "-c", "redis-cli -a … ping"]`, `["CMD-SHELL", "…"]`: the item is the command itself.
        for (const item of array) {
          if (item.literal && /\s/u.test(item.text)) {
            for (const segment of ShellWords.segments(item.text)) {
              CommandRules.evaluate(segment, sink, this.placeholders);
            }
          }
        }
      }
    }
  }

  /** Forms independent of the key: tokens, base64 PEM, a password in a URL, private keys. */
  private shapes(line: string, index: number, sink: LineSink): void {
    for (const { kind, hints, pattern } of KNOWN_TOKEN_SHAPES) {
      if (!hints.some((hint) => line.includes(hint))) {
        continue;
      }
      for (const match of line.matchAll(pattern)) {
        if (DOCUMENTED_EXAMPLE_SECRETS.has(match[0])) {
          continue;
        }
        sink.add(
          `token ${kind}`,
          `token-${kind.toLowerCase().replaceAll(' ', '-')}`,
          `token ${kind}: a literal of length ${codePoints(match[0])}`,
          match[0],
        );
      }
    }
    Base64Credentials.pemShapes(line, sink);
    // A password in a URL is a literal of any length: a three-letter password is a password too.
    for (const match of line.includes('://') ? line.matchAll(URL_PASSWORD) : []) {
      const user = /:\/\/([^:/@]*):/u.exec(match[0])?.[1] ?? '';
      for (const part of literalParts(match.groups?.val ?? '')) {
        const example =
          part === user || TextScanner.EXAMPLE_PASSWORD.test(part) || TextScanner.ELIDED.test(part);
        if (isCredential(part, this.placeholders) && !(example && this.isComment(line))) {
          sink.add(
            TextScanner.URL_FINDING_KEY,
            'url-password',
            `password in a URL: a literal of length ${codePoints(part)}`,
            part,
          );
        }
      }
    }
    // The key fingerprint is by the first body line: the header is the same for all keys.
    const body = this.lines[index + 1] ?? '';
    if (!line.includes('-----BEGIN')) {
      return;
    }
    if (PEM_PRIVATE.test(line)) {
      sink.add('PEM', 'private-key', 'PEM private key', `${line}\n${body}`, false);
    }
    if (PGP_PRIVATE.test(line)) {
      sink.add('PGP', 'private-key', 'PGP private key', `${line}\n${body}`, false);
    }
  }

  /** A YAML scalar without quotes. */
  private static scalar(text: string): string {
    const value = text.trim().replace(/\s+#.*$/u, '');
    const quoted = /^(["'])(.*)\1$/u.exec(value);
    return quoted === null ? value : (quoted[2] as string);
  }

  private static scalarToken(text: string): ShellToken {
    const quoted = /^(["'])(.*)\1$/u.exec(text);
    const value = quoted === null ? text.replace(/\s+#.*$/u, '') : (quoted[2] as string);
    return { text: value, literal: !value.includes('$') };
  }
}
